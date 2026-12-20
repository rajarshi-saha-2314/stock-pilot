import { ActionForm } from "../../components/action-form";
import { OrderLines } from "../../components/order-lines";
import { Card, Empty } from "../../components/ui";
import { formatDay, formatRupees } from "../../lib/format";
import { getBudget, listOrders } from "../../lib/queries";
import { approveAction, editLineAction, rejectAction } from "../actions";

const INPUT = "min-h-11 rounded-lg border border-control bg-surface px-3";

export default async function DraftsPage() {
  const [drafts, budget] = await Promise.all([listOrders(["draft"]), getBudget()]);
  return (
    <>
      <div>
        <h1>Drafts</h1>
        <p className="text-muted">
          Nothing is ordered until you approve it.{" "}
          {formatRupees(Math.max(0, budget.total - budget.used))} of this week&apos;s budget is left
          after these drafts.
        </p>
      </div>
      {drafts.length === 0 && <Empty>No drafts are waiting for you.</Empty>}
      {drafts.map((order) => (
        <Card key={order.id}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2>{order.supplier.name}</h2>
            <p className="text-lg font-semibold">{formatRupees(order.totalCost)}</p>
          </div>
          <p className="text-sm text-muted">
            Order {order.id}, drafted {formatDay(order.simDate)}, arrives about{" "}
            {order.supplier.leadTimeDays} {order.supplier.leadTimeDays === 1 ? "day" : "days"} after
            ordering
          </p>
          {order.totalCost < order.supplier.minOrderValue && (
            <p className="mt-2 text-sm">
              ▲ Below this supplier&apos;s minimum of {formatRupees(order.supplier.minOrderValue)}
            </p>
          )}
          <OrderLines
            lines={order.lines}
            controls={(line) => (
              <ActionForm
                action={editLineAction}
                label="Save"
                describedAs={`Save quantity of ${line.item.name}`}
                hidden={{ lineId: line.id }}
              >
                <label className="text-sm">
                  <span className="sr-only">Quantity of {line.item.name}, </span>
                  <span className="block text-muted">packs of {line.item.packSize}</span>
                  <input
                    // A new quantity from the server must replace what was typed
                    key={line.qty}
                    name="qty"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    required
                    defaultValue={line.qty}
                    className={`${INPUT} w-24`}
                  />
                </label>
              </ActionForm>
            )}
          />
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4">
            <ActionForm
              action={rejectAction}
              label="Reject"
              describedAs={`Reject order ${order.id}`}
              hidden={{ orderId: order.id }}
              variant="danger"
            >
              <label className="text-sm">
                <span className="block text-muted">Note (optional)</span>
                <input name="note" maxLength={500} className={`${INPUT} w-52`} />
              </label>
            </ActionForm>
            <ActionForm
              action={approveAction}
              label="Approve"
              describedAs={`Approve order ${order.id}`}
              hidden={{ orderId: order.id }}
              variant="primary"
            />
          </div>
        </Card>
      ))}
    </>
  );
}
