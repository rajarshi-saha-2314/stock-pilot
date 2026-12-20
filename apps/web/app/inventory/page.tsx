import { Card, LowBadge, Notice } from "../../components/ui";
import { formatNumber } from "../../lib/format";
import { getInventoryOrNull } from "../../lib/queries";

export default async function InventoryPage() {
  const inventory = await getInventoryOrNull();
  return (
    <>
      <div>
        <h1>Inventory</h1>
        <p className="text-muted">Items that run out first are at the top.</p>
      </div>
      {inventory ? (
        <Card className="overflow-x-auto p-0!">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr className="border-b border-line *:px-4 *:py-3 *:font-medium">
                <th scope="col">Item</th>
                <th scope="col" className="text-right">
                  Days of cover
                </th>
                <th scope="col" className="text-right">
                  On hand
                </th>
                <th scope="col" className="text-right">
                  Forecast, 7 days
                </th>
                <th scope="col" className="text-right">
                  On order
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {inventory.map((row) => (
                <tr key={row.itemId} className="*:px-4 *:py-2.5">
                  <th scope="row" className="min-w-44 font-normal">
                    <span className="font-medium">{row.name}</span> {row.isLow && <LowBadge />}
                    <span className="block text-muted">{row.category}</span>
                  </th>
                  <td className="text-right">{row.daysOfCover ?? "–"}</td>
                  <td className="text-right">{formatNumber(row.onHand)}</td>
                  <td className="text-right">{formatNumber(row.forecast7Days)}</td>
                  <td className="text-right">{formatNumber(row.incoming)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <Notice>The forecast service is not available. Please try again in a moment.</Notice>
      )}
    </>
  );
}
