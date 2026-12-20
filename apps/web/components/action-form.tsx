"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionResult } from "../lib/orders";

const STYLES = {
  primary: "bg-accent text-on-accent",
  secondary: "border border-control",
  danger: "border border-control text-critical-ink",
};

interface Props {
  action: (previous: ActionResult | null, form: FormData) => Promise<ActionResult>;
  label: string;
  /** Read by screen readers when the visible label alone is not clear, e.g. "Approve order 12". */
  describedAs?: string;
  hidden?: Record<string, number>;
  variant?: keyof typeof STYLES;
  disabled?: boolean;
  children?: ReactNode;
}

/** A form for one server action: it blocks double submits and shows what the server answered. */
export function ActionForm(props: Props) {
  const { action, label, describedAs, hidden = {}, variant = "secondary", disabled } = props;
  const [result, submit, pending] = useActionState(action, null);
  return (
    <form action={submit} className="flex flex-wrap items-end gap-2">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {props.children}
      <button
        disabled={pending || disabled}
        aria-label={describedAs}
        className={`min-h-11 rounded-lg px-4 text-sm font-medium disabled:opacity-50 ${STYLES[variant]}`}
      >
        {pending ? "Working…" : label}
      </button>
      <p
        role="status"
        className={`basis-full text-sm empty:hidden ${result?.ok ? "text-good-ink" : "text-critical-ink"}`}
      >
        {result?.message}
      </p>
    </form>
  );
}
