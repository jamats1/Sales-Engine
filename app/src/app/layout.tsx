import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Soley + Huanda Sales Engine",
  description: "Multi-brand B2B prospect research platform",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
