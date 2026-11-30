import { cn } from "@/lib/utils";

/**
 * Original 75orDie mark: a graduation cap above a calendar holding "75",
 * with a check badge for attendance. Colours follow the active theme.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      role="img"
      aria-label="75orDie"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-8 w-8", className)}
      fill="none"
    >
      {/* Graduation cap */}
      <path d="M32 2.5 60.5 11.5 32 20.5 3.5 11.5 32 2.5Z" fill="var(--accent)" />
      <path
        d="M60.5 12v10.4"
        stroke="var(--foreground)"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.85"
      />
      <circle cx="60.5" cy="24.6" r="2.3" fill="var(--foreground)" opacity="0.85" />

      {/* Calendar */}
      <rect
        x="6"
        y="25.5"
        width="52"
        height="35"
        rx="9.5"
        stroke="var(--foreground)"
        strokeWidth="2.6"
        opacity="0.9"
      />
      <path
        d="M6.5 36.5h51"
        stroke="var(--foreground)"
        strokeWidth="2.6"
        opacity="0.2"
      />
      <path
        d="M19.5 20.5v7.5M45.5 20.5v7.5"
        stroke="var(--accent)"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* 75 identity */}
      <text
        x="26"
        y="53.5"
        textAnchor="middle"
        fill="var(--accent)"
        fontSize="17"
        fontWeight="700"
        fontFamily="inherit"
        letterSpacing="-0.5"
      >
        75
      </text>

      {/* Attendance check */}
      <circle
        cx="47"
        cy="50"
        r="9.5"
        fill="var(--accent)"
        stroke="var(--background)"
        strokeWidth="2.4"
      />
      <path
        d="m42.8 50.1 3 3 5.6-6"
        stroke="var(--logo-check)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LogoWordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "select-none font-semibold tracking-tight leading-none",
        className
      )}
    >
      <span className="text-accent">75</span>
      <span className="text-foreground">orDie</span>
    </span>
  );
}

export function Brand({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className={markClassName} />
      <LogoWordmark className="text-lg" />
    </span>
  );
}
