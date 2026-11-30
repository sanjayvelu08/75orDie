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
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#090f0c",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="emerald dark" suppressHydrationWarning>
      <head>
        <ThemeScript />
        <StatusBarScript />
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

/**
 * Applies the correct browser chrome colors for a standalone PWA after the app's
 * theme is resolved. Android Chrome uses theme-color + the manifest for the status bar;
 * iOS Safari standalone PWAs benefit from a black (dark) status bar matching the app.
 *
 * Runs after ThemeScript so the resolved appearance (emerald / dark / system) is known.
 */
function StatusBarScript() {
  const STATUS_BAR_SCRIPT = `(function(){function apply(){var meta=document.getElementById("75ordie-theme-color");if(!meta){meta=document.createElement("meta");meta.id="75ordie-theme-color";meta.setAttribute("name","theme-color");document.head.appendChild(meta);}var root=document.documentElement;var emerald=root.classList.contains("emerald");var dark=root.classList.contains("dark")||window.matchMedia("(prefers-color-scheme: dark)").matches;meta.content=emerald?"#090F0C":(dark?"#000000":"#ffffff");if(window.navigator&&window.navigator.userAgentData&&window.navigator.userAgentData.mobile===true){try{if(window.navigator.userAgentData.platform==="Android"){document.body.classList.add("support-standalone");}}catch(e){}}if(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches){document.body.classList.add("support-standalone");}}if(window.matchMedia&&window.matchMedia("(prefers-color-scheme)").addEventListener){window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",apply);window.matchMedia("(prefers-color-scheme: light)").addEventListener("change",apply);}apply();})();`;

  return <script dangerouslySetInnerHTML={{ __html: STATUS_BAR_SCRIPT }} />;
}
