import { RunCard } from "../../components/run-card";
import { Empty } from "../../components/ui";
import { listRuns } from "../../lib/queries";

export default async function RunsPage() {
  const runs = await listRuns(50);
  return (
    <>
      <h1>Agent runs</h1>
      {runs.length === 0 && <Empty>The agent has not run yet.</Empty>}
      {runs.map((run) => (
        <RunCard key={run.id} run={run} />
      ))}
    </>
  );
}
