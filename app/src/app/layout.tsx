import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "AI Sales — Global Commercial Intelligence",
  description:
    "Discover buyers. Identify opportunities. Find suppliers. Close deals.",
};

const themeInit = `(function(){try{var t=localStorage.getItem("ai-sales-theme");var d=t?t!=="light":true;var m=window.matchMedia("(prefers-color-scheme: dark)").matches;var dark=t==="dark"||(t!=="light"&&((t==="system")?m:d));var el=document.documentElement;el.classList.toggle("dark",dark);el.classList.toggle("light",!dark);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable + " dark"} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
