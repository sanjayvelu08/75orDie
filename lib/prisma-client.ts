import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __prisma: PrismaClient | undefined;
};

function buildDatasourceUrl(): string | undefined {
  // The app runs as a long-lived server, so prefer Neon's direct endpoint when
  // it is configured. Prisma's `pgbouncer=true` compatibility mode (required for
  // transaction-mode pooling) disables prepared statements and measured ~4x
  // slower per round trip against this database (~2.0s vs ~0.5s), which was the
  // dominant cost of every API request. Prepared statements are safe on the
  // direct endpoint.
  const directUrl = process.env.DATABASE_URL_UNPOOLED?.trim();
  const raw = directUrl || process.env.DATABASE_URL?.trim();
  if (!raw) return undefined;

  try {
    const parsed = new URL(raw);
    if (!directUrl && parsed.hostname.includes("-pooler")) {
      if (!parsed.searchParams.has("pgbouncer")) {
        parsed.searchParams.set("pgbouncer", "true");
      }
    } else {
      parsed.searchParams.delete("pgbouncer");
    }
    if (!parsed.searchParams.has("connect_timeout")) {
      parsed.searchParams.set("connect_timeout", "30");
    }
    if (!parsed.searchParams.has("pool_timeout")) {
      parsed.searchParams.set("pool_timeout", "30");
    }
    if (!parsed.searchParams.has("connection_limit")) {
      parsed.searchParams.set("connection_limit", "10");
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

const TRANSIENT_DB_CODES = new Set(["P1017", "P1001", "P1002", "P1008", "P2024"]);

/**
 * Neon closes idle server connections; Prisma then surfaces the first query on
 * that connection as P1017 ("Server has closed the connection"), which used to
 * bubble up as a 500 on session lookups. Those errors are safe to retry: the
 * query never reached a completed statement.
 */
export function isTransientDbError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code && TRANSIENT_DB_CODES.has(code)) return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /Server has closed the connection|Connection reset|ECONNRESET|terminating connection due to/i.test(
    message
  );
}

export async function withDbRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientDbError(error) || attempt === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
  throw lastError;
}

const datasourceUrl = buildDatasourceUrl();

export const prisma =
  globalForPrisma.__prisma ??
  new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    transactionOptions: {
      maxWait: 15000,
      timeout: 45000,
    },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

globalForPrisma.__prisma = prisma;

export default prisma;
