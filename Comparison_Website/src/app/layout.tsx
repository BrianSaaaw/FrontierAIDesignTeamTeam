import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Design Arena",
  description: "Blind pairwise voting on AI-generated websites: model × skill",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
