import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: "AegisMesh | Agent Security & Contract Audit Console",
  description:
    "Precision security console for verified AI agent selection, contract clause risk auditing, trust accountability, and operator safeguards.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="aegis-studio-stage min-h-screen text-[#EEF2F6] antialiased selection:bg-[#C7A978]/35 selection:text-[#F3DBB0]">
        {children}
      </body>
    </html>
  );
}
