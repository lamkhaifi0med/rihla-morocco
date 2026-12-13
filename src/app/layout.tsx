import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/latin-400.css";
import "./globals.css";
import "./atlas.css";
import "./visits.css";
export const metadata: Metadata = {
  title: "Rihla · Morocco travel workspace",
  description: "Plan, inspect and adapt a journey through Morocco.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
