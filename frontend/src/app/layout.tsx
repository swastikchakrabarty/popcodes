import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: "AegisMesh | Zero-Trust Autonomy Diorama",
  description:
    "Cryptographically verified multi-agent discovery, contract auditing, EigenTrust, and governance control room.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0b0a09] text-[#e8e1dd] antialiased selection:bg-[#f5b971]/25 selection:text-[#ffddb8]">
        {children}
      </body>
    </html>
  );
}
