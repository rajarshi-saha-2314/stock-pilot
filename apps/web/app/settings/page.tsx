import { ActionForm } from "../../components/action-form";
import { Card } from "../../components/ui";
import { getSettings } from "../../lib/queries";
import { saveBudgetAction } from "../actions";

export default async function SettingsPage() {
  const { weeklyBudget } = await getSettings();
  return (
    <>
      <h1>Settings</h1>
      <Card>
        <ActionForm action={saveBudgetAction} label="Save" variant="primary">
          <label className="basis-full">
            <span className="block font-medium">Weekly budget (₹)</span>
            <span className="block text-sm text-muted">
              All orders of one week, Monday to Sunday, stay within this amount.
            </span>
            <input
              name="weeklyBudget"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              required
              defaultValue={weeklyBudget}
              className="mt-2 min-h-11 w-48 rounded-lg border border-control bg-surface px-3"
            />
          </label>
        </ActionForm>
      </Card>
    </>
  );
}
