import { Suspense } from "react";

import { ResetPasswordForm } from "@/components/onboarding/reset-password-form";

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center">
          <span className="h-1.5 w-10 animate-pulse rounded-full bg-accent" />
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
