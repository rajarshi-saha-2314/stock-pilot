import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nav } from "../components/nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "StockPilot",
  description: "Review the purchase orders that the restocking agent drafted",
};

// Every page shows live shop data, so nothing is rendered at build time
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <Nav />
        <main className="mx-auto grid max-w-5xl gap-6 px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
