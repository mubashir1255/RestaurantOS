import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { io } from "socket.io-client";
import { RefreshCw, Plus, Printer } from "lucide-react";
import { api, key, money, datetime, label } from "../lib/client";
import {
  useData,
  Heading,
  ErrorBox,
  Loading,
  Empty,
  DataTable,
  Badge,
  Modal,
  Editor,
  Pager,
  SearchBox,
} from "./ui";
const transitions = {
  held: ["pending", "cancelled"],
  pending: ["accepted", "rejected", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served", "picked_up", "delivered", "cancelled"],
};
export default function Orders({ ctx, kitchen = false }) {
  const router = useRouter(),
    [refresh, bump] = useState(0),
    [page, setPage] = useState(1),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState(null),
    [station, setStation] = useState("all"),
    [live, setLive] = useState(false);
  const { data, error } = useData(
    kitchen
      ? "/orders?active=1"
      : `/orders?page=${page}&q=${encodeURIComponent(query)}`,
    ctx.branch.id,
    refresh,
  );
  useEffect(() => {
    if (router.query.order) setSelected(Number(router.query.order));
  }, [router.query.order]);
  useEffect(() => {
    const timer = setInterval(() => bump((n) => n + 1), 20000);
    const socket = io({ autoConnect: true });
    socket.on("connect", () => {
      setLive(true);
      socket.emit("join", ctx.branch.id);
    });
    socket.on("changed", () => bump((n) => n + 1));
    socket.on("disconnect", () => setLive(false));
    socket.on("connect_error", () => setLive(false));
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, [ctx.branch.id]);
  const rows = data?.rows || [],
    stations = [...new Set(rows.flatMap((o) => o.items.map((i) => i.station)))];
  return (
    <>
      <Heading
        title={kitchen ? "Kitchen display" : "Orders"}
        subtitle={
          kitchen
            ? "Keep every ticket moving, from acceptance to ready."
            : "Track orders, collect payment and manage service."
        }
      >
        <button className="secondary" onClick={() => bump((n) => n + 1)}>
          <RefreshCw size={16} />
          Refresh
        </button>
        {!kitchen && ctx.permissions.includes("sell") && (
          <Link href="/admin/pos" className="button">
            <Plus size={16} />
            New order
          </Link>
        )}
      </Heading>
      <ErrorBox error={error} />
      {kitchen ? (
        <>
          <div className="toolbar">
            <span className="muted">
              {live ? "Live updates connected" : "Refreshing every 20 seconds"}
            </span>
            <label>
              Station{" "}
              <select
                value={station}
                onChange={(e) => setStation(e.target.value)}
              >
                <option value="all">All stations</option>
                {stations.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="kds">
            {["pending", "accepted", "preparing", "ready"].map((status) => (
              <section className="kds-lane" key={status}>
                <div className="lane-title">
                  <Badge>{status}</Badge>
                  <span>{rows.filter((o) => o.status === status).length}</span>
                </div>
                {rows
                  .filter(
                    (o) =>
                      o.status === status &&
                      (station === "all" ||
                        o.items.some((i) => i.station === station)),
                  )
                  .map((o) => (
                    <article className="ticket" key={o.id}>
                      <button
                        className="ticket-title"
                        onClick={() => setSelected(o.id)}
                      >
                        <strong>#{o.id}</strong>
                        <span>
                          {Math.max(
                            0,
                            Math.floor(
                              (Date.now() -
                                new Date(
                                  o.created_at.replace(" ", "T") + "Z",
                                ).getTime()) /
                                60000,
                            ),
                          )}{" "}
                          min
                        </span>
                      </button>
                      <div className="ticket-meta">
                        {label(o.channel)}
                        {o.table_id ? " · Table " + o.table_id : ""}
                      </div>
                      {o.scheduled_at && (
                        <p className="notice">
                          Scheduled:{" "}
                          {datetime(o.scheduled_at, ctx.branch.timezone)}
                        </p>
                      )}
                      {o.items
                        .filter(
                          (i) => station === "all" || i.station === station,
                        )
                        .map((i) => (
                          <div className="ticket-item" key={i.id}>
                            <strong>
                              {i.quantity} × {i.name}
                            </strong>
                            <small>
                              {i.options.map((x) => x.name).join(", ")}
                            </small>
                            {i.allergens && (
                              <small className="danger-text">
                                Allergens: {i.allergens}
                              </small>
                            )}
                          </div>
                        ))}
                      {o.notes && <p className="ticket-note">{o.notes}</p>}
                      <div className="ticket-footer">
                        <span>{o.customer_name}</span>
                        <button
                          className="small"
                          onClick={() => setSelected(o.id)}
                        >
                          Update
                        </button>
                      </div>
                    </article>
                  ))}
                {!rows.some((o) => o.status === status) && (
                  <Empty>No tickets</Empty>
                )}
              </section>
            ))}
          </div>
        </>
      ) : (
        <div className="card">
          <div className="toolbar">
            <SearchBox
              value={query}
              onChange={(v) => {
                setQuery(v);
                setPage(1);
              }}
              placeholder="Search guest or order number…"
            />
          </div>
          {!data && !error ? (
            <Loading />
          ) : (
            <DataTable
              rows={rows}
              columns={[
                {
                  key: "id",
                  title: "Order",
                  render: (r) => (
                    <button
                      className="text-button"
                      onClick={() => setSelected(r.id)}
                    >
                      #{r.id}
                    </button>
                  ),
                },
                { key: "customer_name", title: "Guest" },
                { key: "channel", render: (r) => label(r.channel) },
                { key: "status", render: (r) => <Badge>{r.status}</Badge> },
                {
                  key: "total_minor",
                  title: "Total",
                  render: (r) => money(r.total_minor, r.currency),
                },
                {
                  key: "balance",
                  title: "Balance",
                  render: (r) =>
                    money(r.total_minor - r.paid_minor, r.currency),
                },
                {
                  key: "created_at",
                  title: "Placed",
                  render: (r) => datetime(r.created_at, ctx.branch.timezone),
                },
              ]}
            />
          )}
          <Pager data={data} onPage={setPage} />
        </div>
      )}
      {selected && (
        <OrderDetail
          ctx={ctx}
          id={selected}
          onClose={() => setSelected(null)}
          onChange={() => bump((n) => n + 1)}
        />
      )}
    </>
  );
}
export function OrderDetail({ ctx, id, onClose, onChange }) {
  const [refresh, bump] = useState(0),
    [error, setError] = useState(null),
    [edit, setEdit] = useState(null),
    [busy, setBusy] = useState(false);
  const { data: o, error: loadError } = useData(
    "/orders/" + id,
    ctx.branch.id,
    refresh,
  );
  const done = {
    dine_in: "served",
    takeaway: "picked_up",
    delivery: "delivered",
  };
  async function status(s) {
    const body = { status: s };
    if (["cancelled", "rejected"].includes(s)) {
      const reason = prompt("Cancellation reason");
      if (!reason) return;
      body.reason = reason;
      if (["preparing", "ready"].includes(o.status)) {
        if (
          !confirm(
            "The food is already being prepared. Confirm cancellation and record its food cost as waste?",
          )
        )
          return;
        body.confirm_waste = true;
      }
    }
    setBusy(true);
    setError(null);
    try {
      await api("/orders/" + id + "/status", {
        method: "PATCH",
        branch: ctx.branch.id,
        body,
      });
      bump((n) => n + 1);
      onChange();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={"Order #" + id} onClose={onClose} wide>
      <ErrorBox error={error || loadError} />
      {!o ? (
        <Loading />
      ) : (
        <>
          <div className="summary-strip">
            <Badge>{o.status}</Badge>
            <span>
              {label(o.channel)} · {o.customer_name}
            </span>
            <span>{datetime(o.created_at, ctx.branch.timezone)}</span>
          </div>
          {o.notes && <p className="notice">Kitchen notes: {o.notes}</p>}
          {o.address && (
            <p>
              Deliver to: {o.address} · {o.phone}
            </p>
          )}
          <DataTable
            rows={o.items}
            columns={[
              {
                key: "name",
                title: "Item",
                render: (r) => (
                  <>
                    <strong>{r.name}</strong>
                    <small className="block muted">
                      {r.options.map((x) => x.name).join(", ")}
                    </small>
                    {r.allergens && (
                      <small className="block danger-text">{r.allergens}</small>
                    )}
                  </>
                ),
              },
              { key: "quantity", title: "Qty" },
              {
                key: "line_minor",
                title: "Amount",
                render: (r) => money(r.line_minor, o.currency),
              },
            ]}
          />
          <div className="receipt-totals">
            {[
              ["Subtotal", o.subtotal_minor],
              ["Discount", -o.discount_minor],
              ["Tax", o.tax_minor],
              ["Service", o.service_minor],
              ["Delivery", o.delivery_minor],
              ["Total", o.total_minor],
              ["Collected", o.paid_minor],
              ["Balance", o.total_minor - o.paid_minor],
            ].map(([name, n]) => (
              <div key={name}>
                <span>{name}</span>
                <strong>{money(n, o.currency)}</strong>
              </div>
            ))}
          </div>
          <div className="actions wrap">
            {(transitions[o.status] || [])
              .filter(
                (s) =>
                  !["served", "picked_up", "delivered"].includes(s) ||
                  s === done[o.channel],
              )
              .filter(
                (s) =>
                  ctx.user.role !== "kitchen" ||
                  ["accepted", "preparing", "ready"].includes(s),
              )
              .map((s) => (
                <button
                  key={s}
                  disabled={busy}
                  className={
                    ["cancelled", "rejected"].includes(s)
                      ? "danger secondary"
                      : "secondary"
                  }
                  onClick={() => status(s)}
                >
                  {label(s)}
                </button>
              ))}
            {ctx.permissions.includes("sell") &&
              o.paid_minor < o.total_minor &&
              !["cancelled", "rejected", "held"].includes(o.status) && (
                <button
                  onClick={() =>
                    setEdit({
                      kind: "payment",
                      amount_minor: o.total_minor - o.paid_minor,
                      idempotency_key: key(),
                    })
                  }
                >
                  Collect payment
                </button>
              )}
            {ctx.permissions.includes("refund") && o.paid_minor > 0 && (
              <button
                className="secondary danger"
                onClick={() =>
                  setEdit({
                    kind: "refund",
                    amount_minor: o.paid_minor,
                    idempotency_key: key(),
                  })
                }
              >
                Refund
              </button>
            )}
            <a
              className="button secondary"
              href={`/receipt/${o.id}?branch=${ctx.branch.id}`}
              target="_blank"
              rel="noreferrer"
            >
              <Printer size={16} />
              Receipt
            </a>
          </div>
          <h3>Payment history</h3>
          <DataTable
            rows={o.payments}
            columns={[
              { key: "kind" },
              { key: "method" },
              {
                key: "amount_minor",
                title: "Amount",
                render: (r) => money(r.amount_minor, o.currency),
              },
              { key: "reference" },
              { key: "reason" },
            ]}
          />
          {edit && (
            <Editor
              title={
                edit.kind === "refund" ? "Record refund" : "Collect payment"
              }
              initial={edit}
              fields={[
                {
                  key: "amount_minor",
                  type: "money",
                  title: "Amount",
                  min: 0.01,
                },
                {
                  key: "method",
                  type: "select",
                  default: "cash",
                  options: ["cash", "card", "bank_transfer"],
                },
                {
                  key: "tendered_minor",
                  type: "money",
                  title: "Cash tendered (optional)",
                  required: false,
                  hint: "Only the payment amount is recorded. Return any change to the guest.",
                },
                {
                  key: "reference",
                  required: false,
                  title: "External terminal / bank reference",
                },
                {
                  key: "reason",
                  required: edit.kind === "refund",
                  title: "Reason",
                },
              ]}
              onClose={() => setEdit(null)}
              onSave={async (b) => {
                await api("/orders/" + id + "/payments", {
                  method: "POST",
                  branch: ctx.branch.id,
                  body: {
                    ...b,
                    kind: edit.kind,
                    idempotency_key: edit.idempotency_key,
                  },
                });
                bump((n) => n + 1);
                onChange();
              }}
            />
          )}
        </>
      )}
    </Modal>
  );
}
