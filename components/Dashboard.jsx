import { useState } from "react";
import Link from "next/link";
import {
  Download,
  Plus,
  ReceiptText,
  Wallet,
  ChartNoAxesCombined,
  ShoppingBag,
} from "lucide-react";
import { money, label } from "../lib/client";
import {
  Heading,
  Metric,
  useData,
  ErrorBox,
  Loading,
  DataTable,
  Empty,
} from "./ui";
import Resources from "./Resources";
export default function Dashboard({ ctx, reports = false }) {
  const now = new Date(),
    [from, setFrom] = useState(
      new Date(now.getTime() - 6 * 86400000).toISOString().slice(0, 10),
    ),
    [to, setTo] = useState(now.toISOString().slice(0, 10));
  const { data, error } = useData(
    `/${reports ? "reports" : "dashboard"}?from=${from}&to=${to}`,
    ctx.branch.id,
  );
  const currency = ctx.tenant.currency,
    m = data?.metrics;
  const days = Object.entries(data?.by_day || {}).sort((a, b) =>
      a[0].localeCompare(b[0]),
    ),
    maximum = Math.max(...days.map((x) => x[1]), 1);
  return (
    <>
      <Heading
        title={reports ? "Sales & profit" : "Restaurant overview"}
        subtitle={
          reports
            ? "Completed sales, recorded costs and cash movement."
            : "A clear view of what’s happening at your restaurant."
        }
      >
        {reports ? (
          <a
            className="button secondary"
            href={`/api/v1/reports.csv?branch_id=${ctx.branch.id}&from=${from}&to=${to}`}
          >
            <Download size={17} />
            Export CSV
          </a>
        ) : (
          <Link className="button" href="/admin/pos">
            <Plus size={17} />
            New order
          </Link>
        )}
      </Heading>
      <div className="filters">
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <span>Dates in {ctx.branch.timezone}</span>
      </div>
      <ErrorBox error={error} />
      {!data && !error ? (
        <Loading />
      ) : (
        m && (
          <>
            <div className="metrics">
              <Metric
                title="Net sales"
                value={money(m.net_sales_minor, currency)}
                note="Completed orders, after discounts and refunds"
                icon={Wallet}
              />
              <Metric
                title="Orders completed"
                value={m.orders}
                note={`${data.active_orders} orders in progress`}
                icon={ReceiptText}
              />
              <Metric
                title="Average order"
                value={money(m.average_order_minor, currency)}
                note="Net sales per completed order"
                icon={ShoppingBag}
              />
              <Metric
                title="Estimated profit"
                value={money(m.estimated_profit_minor, currency)}
                note="After food cost, waste and recorded expenses"
                icon={ChartNoAxesCombined}
              />
            </div>
            <div className="dashboard-grid">
              <section className="card">
                <div className="card-head">
                  <h2>Sales performance</h2>
                  <span className="legend">Net sales · {currency}</span>
                </div>
                {days.length ? (
                  <div
                    className="chart"
                    role="img"
                    aria-label={days
                      .map(([day, n]) => `${day}: ${money(n, currency)}`)
                      .join(", ")}
                  >
                    {days.map(([day, n]) => (
                      <div className="bar-column" key={day}>
                        <span>{money(n, currency)}</span>
                        <div
                          style={{
                            height: Math.max(2, (n / maximum) * 180) + "px",
                          }}
                        />
                        <small>
                          {new Date(day + "T12:00:00").toLocaleDateString(
                            "en",
                            { month: "short", day: "numeric" },
                          )}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty>No completed sales in this date range.</Empty>
                )}
              </section>
              <section className="card">
                <div className="card-head">
                  <h2>Sales by channel</h2>
                </div>
                <div className="channel-list">
                  {Object.entries(data.by_channel).map(([name, n]) => (
                    <div key={name}>
                      <div>
                        <strong>{label(name)}</strong>
                        <span>{money(n, currency)}</span>
                      </div>
                      <progress
                        value={n}
                        max={Math.max(1, m.net_sales_minor)}
                      />
                    </div>
                  ))}
                  {!Object.keys(data.by_channel).length && <Empty />}
                </div>
              </section>
            </div>
            <div className="dashboard-grid">
              <section className="card">
                <div className="card-head">
                  <h2>Popular menu items</h2>
                  <span className="muted">Before discounts</span>
                </div>
                <DataTable
                  rows={data.top_items}
                  columns={[
                    { key: "name", title: "Item" },
                    { key: "quantity", title: "Sold" },
                    {
                      key: "sales_minor",
                      title: "Item sales",
                      render: (r) => money(r.sales_minor, currency),
                    },
                  ]}
                />
              </section>
              <section className="card">
                <div className="card-head">
                  <h2>Low stock</h2>
                  <span className="count">{data.low_stock.length}</span>
                </div>
                <DataTable
                  rows={data.low_stock}
                  columns={[
                    { key: "name", title: "Ingredient" },
                    {
                      key: "quantity",
                      title: "Remaining",
                      render: (r) => (
                        <span className="danger-text">
                          {Number(r.quantity)} {r.unit}
                        </span>
                      ),
                    },
                    {
                      key: "low_threshold",
                      title: "Alert at",
                      render: (r) => Number(r.low_threshold),
                    },
                  ]}
                />
              </section>
            </div>
            {reports && (
              <>
                <div className="dashboard-grid">
                  <section className="card">
                    <div className="card-head">
                      <h2>Profit reconciliation</h2>
                    </div>
                    <DataTable
                      rows={Object.entries(m)
                        .filter(([k]) => k.endsWith("_minor"))
                        .map(([name, value]) => ({
                          id: name,
                          name: label(name.replace("_minor", "")),
                          value,
                        }))}
                      columns={[
                        { key: "name", title: "Metric" },
                        {
                          key: "value",
                          title: "Amount",
                          render: (r) => money(r.value, currency),
                        },
                      ]}
                    />
                    <p className="card-note">
                      Sales are grouped by completion date. Later refunds
                      restate the original sale. Cash flow uses payment dates.
                      Profit excludes unrecorded overhead and is an estimate.
                    </p>
                  </section>
                  <section className="card">
                    <div className="card-head">
                      <h2>Payments & guest activity</h2>
                    </div>
                    <DataTable
                      rows={Object.entries(data.payments_by_method).map(
                        ([name, value]) => ({ name, value }),
                      )}
                      columns={[
                        { key: "name", render: (r) => label(r.name) },
                        {
                          key: "value",
                          title: "Net collected",
                          render: (r) => money(r.value, currency),
                        },
                      ]}
                    />
                    <div className="mini-metrics">
                      <Metric
                        title="Identified customers"
                        value={data.customers.identified}
                      />
                      <Metric
                        title="Repeat customers"
                        value={data.customers.repeat}
                      />
                    </div>
                    <DataTable
                      rows={Object.entries(data.reservations).map(
                        ([status, count]) => ({ status, count }),
                      )}
                      columns={[
                        { key: "status", title: "Reservation status" },
                        { key: "count" },
                      ]}
                    />
                  </section>
                </div>
                <Resources
                  ctx={ctx}
                  resource="expenses"
                  title="Operating expenses"
                  compact
                />
              </>
            )}
          </>
        )
      )}
    </>
  );
}
