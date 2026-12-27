import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: "AegisMesh | Zero-Trust Control Room",
  description:
    "Cryptographically verified multi-agent discovery, contract auditing, EigenTrust, and governance control room.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#080e19] text-[#dde2f2] antialiased selection:bg-[#2fd9f4]/25 selection:text-[#a2eeff]">
        {children}
      </body>
    </html>
  );
}
