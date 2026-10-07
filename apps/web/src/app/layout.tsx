import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Nex Scraper — The web, in your workspace",
    template: "%s | Nex Scraper",
  },
  description:
    "Turn web pages into clean Markdown. Submit URLs, follow progress, and keep your scrapes in one place.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
