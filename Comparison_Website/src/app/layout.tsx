import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Inter for the whole arena UI. next/font downloads it at build time and serves it from our own domain.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Design Battle",
  description: "Blind pairwise voting on AI-generated websites: model × skill",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="antialiased">{children}</body>
    </html>
  );
}
