import type { Metadata, Viewport } from "next";

import { AppFrame } from "@/components/layout/app-frame";
import { AppProvider } from "@/components/providers/app-provider";
import { ThemeScript } from "@/components/providers/theme-script";
import { ToastProvider } from "@/components/ui/toast";

import "./globals.css";

export const metadata: Metadata = {
  title: "75orDie — Attendance & Timetable",
  description:
    "Track your timetable, attendance and 75% target in one clean student dashboard.",
  applicationName: "75orDie",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body>
        <ToastProvider>
          <AppProvider>
            <AppFrame>{children}</AppFrame>
          </AppProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
