import "@workspace/ui/globals.css";
import { Archivo, Geist, Geist_Mono } from "next/font/google";

const sans = Geist({ subsets: ["latin"], variable: "--geist" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--geist-mono" });
const heading = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--archivo",
});

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      className={`dark ${sans.variable} ${heading.variable} ${mono.variable} font-sans antialiased`}
      lang="en"
    >
      <body>
        <a
          className="focus:bg-primary focus:text-primary-foreground sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:px-4 focus:py-2"
          href="#main"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
