import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "./pwa";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fence Gentz Video Maker",
  description: "Turn job-site clips into a finished, captioned video.",
  applicationName: "Fence Gentz",
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    title: "Fence Gentz",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
  // Next only emits the generic tag; older iOS needs the Apple one for full-screen.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#2f5d3a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
