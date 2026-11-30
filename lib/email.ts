interface SendPasswordResetParams {
  to: string;
  resetUrl: string;
}

export interface EmailConfigStatus {
  provider: "resend" | "smtp-pending" | "unconfigured";
  configured: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function getEmailConfigStatus(): EmailConfigStatus {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const emailFrom = process.env.EMAIL_FROM?.trim();
  if (resendKey && emailFrom) {
    return { provider: "resend", configured: true };
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  if (smtpHost) {
    return { provider: "smtp-pending", configured: false };
  }

  return { provider: "unconfigured", configured: false };
}

/**
 * Sends a password reset email when Resend credentials are configured.
 * When credentials are not configured yet (Option B), logs a non-sensitive
 * notice without exposing reset tokens or failing registration/login flows.
 */
export async function sendPasswordResetEmail({
  to,
  resetUrl,
}: SendPasswordResetParams): Promise<void> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const emailFrom = process.env.EMAIL_FROM?.trim();

  if (resendKey && emailFrom) {
    const safeUrl = escapeHtml(resetUrl);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [to],
        subject: "Reset your 75orDie password",
        text: `Reset your 75orDie password by visiting this link (valid for 1 hour):\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #111827;">
            <h2 style="margin: 0 0 12px; font-size: 20px;">Reset your 75orDie password</h2>
            <p style="margin: 0 0 20px; line-height: 1.5; color: #4b5563;">
              We received a request to reset the password for your 75orDie account. This link expires in 1 hour.
            </p>
            <a href="${safeUrl}" style="display: inline-block; padding: 12px 20px; border-radius: 10px; background: #168fa3; color: #ffffff; text-decoration: none; font-weight: 600;">
              Reset Password
            </a>
            <p style="margin: 20px 0 0; font-size: 12px; color: #6b7280;">
              If you did not request a password reset, you can safely ignore this email.
            </p>
          </div>
        `,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.error("[email] Resend API rejected password reset email:", response.status, errorText);
      throw new Error("Unable to send password reset email.");
    }
    return;
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  if (smtpHost) {
    console.warn(
      "[email] SMTP_HOST is set, but SMTP transport package is not installed. Configure RESEND_API_KEY and EMAIL_FROM in .env.local or install nodemailer for SMTP delivery."
    );
    return;
  }

  console.warn(
    "[email] Password reset email skipped: configure RESEND_API_KEY and EMAIL_FROM in .env.local to enable email delivery."
  );
}
