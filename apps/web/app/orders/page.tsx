import { ActionForm } from "../../components/action-form";
import { OrderLines } from "../../components/order-lines";
import { Card, Empty, StatusBadge } from "../../components/ui";
import { formatDay, formatRupees } from "../../lib/format";
import { listOrders } from "../../lib/queries";
import { receiveAction } from "../actions";

export default async function OrdersPage() {
  const orders = await listOrders(["approved", "rejected", "received"]);
  return (
    <>
      <h1>Orders</h1>
      {orders.length === 0 && <Empty>No orders yet. Approved drafts appear here.</Empty>}
      {orders.map((order) => (
        <Card key={order.id}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2>{order.supplier.name}</h2>
            <StatusBadge status={order.status} />
            <p className="ml-auto text-lg font-semibold">{formatRupees(order.totalCost)}</p>
          </div>
          <p className="text-sm text-muted">
            Order {order.id}, drafted {formatDay(order.simDate)}
          </p>
          {order.decidedNote && <p className="mt-2">Your note: {order.decidedNote}</p>}
          <details className="mt-2">
            <summary className="cursor-pointer py-2 text-sm text-accent">
              {order.lines.length} {order.lines.length === 1 ? "item" : "items"}
            </summary>
            <OrderLines lines={order.lines} />
          </details>
          {order.status === "approved" && (
            <ActionForm
              action={receiveAction}
              label="Mark received"
              describedAs={`Mark order ${order.id} as received`}
              hidden={{ orderId: order.id }}
              variant="primary"
            />
          )}
        </Card>
      ))}
    </>
  );
}
