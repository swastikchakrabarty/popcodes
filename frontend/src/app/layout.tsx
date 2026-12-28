import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: "AegisMesh | Zero-Trust Agent Security Console",
  description:
    "Cryptographically verified multi-agent marketplace, contract clause risk auditing, EigenTrust, and operator governance console.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0B0D10] text-[#EEF2F6] antialiased selection:bg-[#C7A978]/30 selection:text-[#FFDEA9]">
        {children}
      </body>
    </html>
  );
}
