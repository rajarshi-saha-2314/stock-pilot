"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  ["/", "Overview"],
  ["/drafts", "Drafts"],
  ["/orders", "Orders"],
  ["/inventory", "Inventory"],
  ["/runs", "Runs"],
  ["/settings", "Settings"],
] as const;

export function Nav() {
  const current = usePathname();
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 px-4">
        <span className="py-3 font-semibold">StockPilot</span>
        <nav aria-label="Main" className="-mx-2 flex overflow-x-auto">
          {PAGES.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={current === href ? "page" : undefined}
              className="border-b-2 border-transparent px-2 py-3 text-sm sm:px-3 text-muted hover:text-ink aria-[current=page]:border-accent aria-[current=page]:font-medium aria-[current=page]:text-ink"
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
