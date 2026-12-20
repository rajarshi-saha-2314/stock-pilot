// Small building blocks shared by the pages.
import type { ReactNode } from "react";
import { formatRupees } from "../lib/format";
import type { OrderStatus, Run } from "../lib/queries";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-line bg-surface p-4 ${className}`}>
      {children}
    </section>
  );
}

export function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
    </Card>
  );
}

export function BudgetMeter({ used, total }: { used: number; total: number }) {
  const percent = total > 0 ? Math.min(100, (used / total) * 100) : used > 0 ? 100 : 0;
  const left = total - used;
  return (
    <div>
      <p className="text-sm text-muted">
        {left < 0 ? "Over budget this week" : "Budget left this week"}
      </p>
      <p className="mt-1 text-2xl font-semibold">{formatRupees(Math.abs(left))}</p>
      <div
        role="meter"
        aria-label="Weekly budget used"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.min(used, total)}
        aria-valuetext={`${formatRupees(used)} of ${formatRupees(total)} used`}
        className="mt-3 h-2 overflow-hidden rounded-full bg-track"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-2 text-sm text-muted">
        {formatRupees(used)} of {formatRupees(total)} used, pending drafts included
      </p>
    </div>
  );
}

const STATUS = {
  draft: ["●", "text-accent", "Draft"],
  approved: ["✓", "text-good-ink", "Approved"],
  received: ["✓", "text-good-ink", "Received"],
  rejected: ["✕", "text-critical-ink", "Rejected"],
  running: ["●", "text-accent", "Running"],
  succeeded: ["✓", "text-good-ink", "Succeeded"],
  failed: ["✕", "text-critical-ink", "Failed"],
  timeout: ["✕", "text-critical-ink", "Timed out"],
} as const;

export function StatusBadge({ status }: { status: OrderStatus | Run["status"] }) {
  const [icon, color, label] = STATUS[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-sm">
      <span aria-hidden className={color}>
        {icon}
      </span>
      {label}
    </span>
  );
}

export function LowBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-warning px-2 text-xs font-medium text-[#0b0b0b]">
      <span aria-hidden>▲</span> Low
    </span>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-xl border border-warning bg-surface p-4 text-sm">
      {children}
    </p>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <Card className="text-muted">{children}</Card>
);
