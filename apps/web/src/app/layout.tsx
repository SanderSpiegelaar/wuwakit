import "@workspace/ui/globals.css";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "WuWaKit",
  description: "Wuthering Waves account optimizer and planner",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      className={`dark ${sans.variable} ${mono.variable} font-sans antialiased`}
      lang="en"
    >
      <body>{children}</body>
    </html>
  );
}
