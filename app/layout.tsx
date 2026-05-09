import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Skate Runner",
  description: "A three-lane skateboard parkour game built with Next.js and Phaser."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
