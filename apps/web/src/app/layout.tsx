import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";

// Downloaded at build time and served from this app, so no request leaves for Google.
// Both are variable fonts: one file each covers every weight. Their CSS variables feed
// --font-sans and --font-display in globals.css.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Nex Scraper — The web, in your workspace",
    template: "%s | Nex Scraper",
  },
  description: "Turn web pages into clean Markdown. Submit URLs, follow progress, and keep your scrapes in one place.",
};
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render every page per request: its scripts need that request's CSP nonce (see src/proxy.ts),
  // which a page prerendered at build time would not have.
  await connection();
  return (
    // Lets Next turn smooth scrolling off while it scrolls to the top on navigation.
    <html lang="en" className={`${inter.variable} ${jakarta.variable}`} data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
