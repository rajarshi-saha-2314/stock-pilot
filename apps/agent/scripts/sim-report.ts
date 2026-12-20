// Turns the simulation results into the tables in docs/EVAL_RESULTS.md.
import type { AgentMetrics, Metrics } from "./simulation.js";

const START_MARK = "<!-- simulation:start -->";
const END_MARK = "<!-- simulation:end -->";

const units = (value: number) => value.toLocaleString("en-IN");
const rupees = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;
const percent = (part: number, whole: number) =>
  whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(1)}%`;

const ROWS: [string, (metrics: Metrics) => string][] = [
  ["Lost sales, units", (m) => `${units(m.lostUnits)} (${percent(m.lostUnits, m.demandUnits)})`],
  ["Lost sales, value at cost", (m) => rupees(m.lostValue)],
  ["Wasted past shelf life, units", (m) => units(m.wastedUnits)],
  ["Wasted past shelf life, value at cost", (m) => rupees(m.wastedValue)],
  ["Average stock value held", (m) => rupees(m.averageStockValue)],
  ["Ordered in total", (m) => rupees(m.orderedValue)],
  ["Weeks within the budget", (m) => `${m.weeksWithinBudget} of ${m.weeks}`],
];

export const baselineTable = (baseline: Metrics) =>
  [
    "| Metric | Reorder point |",
    "|---|---:|",
    ...ROWS.map(([name, format]) => `| ${name} | ${format(baseline)} |`),
  ].join("\n");

export function formatReport(baseline: Metrics, agent: Metrics, runs: AgentMetrics): string {
  return `## Simulation: agent vs reorder point

${runs.runs} simulated days, ${agent.firstDay} to ${agent.lastDay}, model \`${runs.model}\`. Both policies start from the same stock and meet the same demand.

| Metric | Agent | Reorder point |
|---|---:|---:|
${ROWS.map(([name, format]) => `| ${name} | ${format(agent)} | ${format(baseline)} |`).join("\n")}

| Agent runs | |
|---|---:|
| Drafts valid on the first call | ${percent(runs.validFirstDrafts, runs.firstDrafts)} (${runs.validFirstDrafts} of ${runs.firstDrafts}) |
| Tool calls per run | ${runs.toolCallsPerRun.toFixed(1)} |
| Cost per run | $${runs.costPerRun.toFixed(4)} |
| Failed runs | ${runs.failedRuns} of ${runs.runs} |

The reorder point orders back up to 7 days of average sales when stock falls below 3 days, and ignores budget and shelf life. Agent drafts are approved automatically, but only if they pass every ordering rule. Orders arrive after the supplier's lead time, the oldest units sell first, and expired units are thrown away.`;
}

/** Replace the simulation section of the file, or add it at the end. Other sections stay. */
export function updateSection(file: string, report: string): string {
  const section = `${START_MARK}\n\n${report}\n\n${END_MARK}`;
  const start = file.indexOf(START_MARK);
  const end = file.indexOf(END_MARK);
  if (start === -1 || end === -1) return `${file.trimEnd()}\n\n${section}\n`;
  return file.slice(0, start) + section + file.slice(end + END_MARK.length);
}
