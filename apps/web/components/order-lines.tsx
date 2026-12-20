import type { ReactNode } from "react";
import { formatNumber, formatRupees } from "../lib/format";
import type { OrderWithLines } from "../lib/queries";

type Line = OrderWithLines["lines"][number];

/** Order lines as a list, which stays readable on a phone. `controls` adds the edit form. */
export function OrderLines({
  lines,
  controls,
}: {
  lines: Line[];
  controls?: (line: Line) => ReactNode;
}) {
  return (
    <ul className="divide-y divide-line">
      {lines.map((line) => (
        <li
          key={line.id}
          className={`grid gap-2 py-3 sm:gap-6 ${controls ? "sm:grid-cols-[1fr_11rem]" : ""}`}
        >
          <div>
            <p>
              <span className="font-medium">{line.item.name}</span>{" "}
              <span className="text-muted">
                {formatNumber(line.qty)} × {formatRupees(line.unitCost)} ={" "}
                {formatRupees(line.qty * line.unitCost)}
              </span>
              {line.editedByOwner && <span className="text-sm text-muted"> · edited by you</span>}
            </p>
            <p className="mt-1 text-sm text-muted">{line.reason}</p>
          </div>
          {controls?.(line)}
        </li>
      ))}
    </ul>
  );
}
