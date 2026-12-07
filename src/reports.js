const db = require("./db");
const { dateRange, DateTime, ratio } = require("./lib");
const { scoped, finalStates, activeStates } = require("./orders");
async function report(ctx, query) {
  const range = dateRange(query, ctx.branch);
  const orders = await db("orders")
    .where(scoped(ctx))
    .whereIn("status", finalStates)
    .where("completed_at", ">=", range.from)
    .where("completed_at", "<", range.to);
  const ids = orders.map((x) => x.id);
  const paymentRows = ids.length
    ? await db("payments").where(scoped(ctx)).whereIn("order_id", ids)
    : [];
  const lines = ids.length
    ? await db("order_items").whereIn("order_id", ids)
    : [];
  const periodPayments = await db("payments")
    .where(scoped(ctx))
    .where("created_at", ">=", range.from)
    .where("created_at", "<", range.to);
  const expenses = await db("expenses")
    .where(scoped(ctx))
    .where("expense_date", ">=", range.fromDate)
    .where("expense_date", "<", range.toDate);
  const movements = await db("stock_movements")
    .where(scoped(ctx))
    .where({ kind: "waste" })
    .where("created_at", ">=", range.from)
    .where("created_at", "<", range.to);
  const cancellations = await db("orders")
    .where(scoped(ctx))
    .whereIn("status", ["cancelled", "rejected"])
    .where({ stock_returned: false })
    .where("created_at", ">=", range.from)
    .where("created_at", "<", range.to);
  const metrics = {
    orders: orders.length,
    gross_minor: 0,
    discount_minor: 0,
    refund_minor: 0,
    net_sales_minor: 0,
    tax_minor: 0,
    service_minor: 0,
    delivery_minor: 0,
    cost_minor: 0,
    cashflow_minor: 0,
    expenses_minor: expenses.reduce((s, e) => s + e.amount_minor, 0),
    waste_minor:
      Math.round(
        movements.reduce(
          (s, m) => s - Math.min(0, Number(m.quantity)) * Number(m.cost_minor),
          0,
        ),
      ) + cancellations.reduce((s, o) => s + o.cost_minor, 0),
  };
  const byDay = {},
    byChannel = {},
    byStaff = {},
    paymentsByMethod = {};
  for (const o of orders) {
    const refund = paymentRows
      .filter((p) => p.order_id === o.id && p.kind === "refund")
      .reduce((s, p) => s + p.amount_minor, 0);
    const factor = o.total_minor ? Math.max(0, 1 - refund / o.total_minor) : 1;
    const net = Math.round((o.subtotal_minor - o.discount_minor) * factor);
    metrics.gross_minor += o.subtotal_minor;
    metrics.discount_minor += o.discount_minor;
    metrics.refund_minor += refund;
    metrics.net_sales_minor += net;
    metrics.tax_minor += Math.round(o.tax_minor * factor);
    metrics.service_minor += Math.round(o.service_minor * factor);
    metrics.delivery_minor += Math.round(o.delivery_minor * factor);
    metrics.cost_minor += o.cost_minor;
    const day = DateTime.fromSQL(o.completed_at, { zone: "utc" })
      .setZone(ctx.branch.timezone)
      .toISODate();
    byDay[day] = (byDay[day] || 0) + net;
    byChannel[o.channel] = (byChannel[o.channel] || 0) + net;
    byStaff[o.created_by || "guest"] =
      (byStaff[o.created_by || "guest"] || 0) + net;
  }
  for (const p of periodPayments) {
    const signed = p.amount_minor * (p.kind === "refund" ? -1 : 1);
    metrics.cashflow_minor += signed;
    paymentsByMethod[p.method] = (paymentsByMethod[p.method] || 0) + signed;
  }
  metrics.gross_profit_minor = metrics.net_sales_minor - metrics.cost_minor;
  metrics.estimated_profit_minor =
    metrics.gross_profit_minor +
    metrics.service_minor +
    metrics.delivery_minor -
    metrics.expenses_minor -
    metrics.waste_minor;
  metrics.average_order_minor = orders.length
    ? Math.round(metrics.net_sales_minor / orders.length)
    : 0;
  const top = {},
    categories = {};
  for (const l of lines) {
    if (!top[l.name])
      top[l.name] = { name: l.name, quantity: 0, sales_minor: 0 };
    top[l.name].quantity += l.quantity;
    top[l.name].sales_minor += l.line_minor;
    categories[l.category_name] =
      (categories[l.category_name] || 0) + l.line_minor;
  }
  const customerCounts = {};
  for (const o of orders)
    if (o.customer_id)
      customerCounts[o.customer_id] = (customerCounts[o.customer_id] || 0) + 1;
  const reservations = await db("reservations")
    .where(scoped(ctx))
    .where("starts_at", ">=", range.from)
    .where("starts_at", "<", range.to);
  const statusCounts = {};
  for (const r of reservations)
    statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
  const lowStock = await db("ingredients")
    .where({ ...scoped(ctx), is_active: true })
    .whereColumn("quantity", "<=", "low_threshold");
  const active = await db("orders")
    .where(scoped(ctx))
    .whereIn("status", activeStates)
    .count({ n: "id" })
    .first();
  return {
    range,
    metrics,
    active_orders: Number(active.n),
    low_stock: lowStock,
    by_day: byDay,
    by_channel: byChannel,
    by_staff: byStaff,
    payments_by_method: paymentsByMethod,
    top_items: Object.values(top)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10),
    categories,
    customers: {
      identified: Object.keys(customerCounts).length,
      repeat: Object.values(customerCounts).filter((n) => n > 1).length,
    },
    reservations: statusCounts,
  };
}
module.exports = { report };
