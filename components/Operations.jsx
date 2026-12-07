import { useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { api, key, money, datetime, label, localInput } from "../lib/client";
import {
  Heading,
  useData,
  Loading,
  ErrorBox,
  Editor,
  Modal,
  Field,
  DataTable,
  Badge,
  Metric,
} from "./ui";
import Resources, { Tabs } from "./Resources";
export default function Operations({ ctx, module }) {
  const [refresh, bump] = useState(0),
    [edit, setEdit] = useState(null),
    [error, setError] = useState(null),
    [tab, setTab] = useState(
      module === "inventory"
        ? "ingredients"
        : module === "purchases"
          ? "purchases"
          : module === "staff"
            ? "staff"
            : module,
    ),
    [busy, setBusy] = useState(false);
  const branch = ctx.branch.id,
    currency = ctx.tenant.currency;
  const paths = {
    inventory: "/inventory/movements",
    purchases: "/purchases",
    reservations: "/reservations",
    cash: "/cash",
    attendance: "/attendance",
    staff: "/staff",
  };
  const { data, error: loadError } = useData(paths[module], branch, refresh);
  const { data: lookups } = useData("/lookups", branch, refresh);
  const { data: shifts } = useData(
    ctx.plan.features.includes("attendance") &&
      (module === "staff" || module === "attendance")
      ? "/shifts"
      : null,
    branch,
    refresh,
  );
  const userName = (id) =>
      lookups?.users?.find((u) => u.id === id)?.name ||
      (id === ctx.user.id ? ctx.user.name : "Staff #" + id),
    ingredientName = (id) =>
      lookups?.ingredients?.find((i) => i.id === id)?.name || id;
  const pick = (key, collection, title) => ({
    key,
    type: "select",
    numeric: true,
    title,
    options: (lookups?.[collection] || []).map((x) => ({
      value: x.id,
      label: x.name,
    })),
  });
  async function mutate(path, body, method = "POST") {
    await api(path, { method, body, branch });
    bump((n) => n + 1);
  }
  async function action(path, body) {
    setBusy(true);
    setError(null);
    try {
      await mutate(path, body);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const names = {
    inventory: "Inventory",
    purchases: "Purchases",
    reservations: "Reservations",
    cash: "Cash register",
    attendance: "Attendance",
    staff: "Staff & shifts",
  };
  let fields = [],
    initial = edit || {},
    save = async () => {};
  if (edit) {
    if (module === "inventory") {
      fields = [
        pick("ingredient_id", "ingredients", "Ingredient"),
        {
          key: "kind",
          type: "select",
          options: ["receipt", "adjustment", "waste", "transfer"],
          default: "receipt",
        },
        {
          key: "quantity",
          type: "number",
          step: ".001",
          hint: "Positive for receipts, waste and transfers. Signed for adjustments.",
        },
        { key: "unit", type: "select", options: ["g", "kg", "ml", "l", "pcs"] },
        {
          key: "cost_minor",
          type: "number",
          step: ".0001",
          title: "Cost per stock unit (minor units)",
          default: 0,
          hint: "For positive stock only. Use the ingredient’s stored unit; 100 minor units = 1 currency unit.",
        },
        { key: "reason" },
        {
          key: "destination_branch_id",
          type: "select",
          numeric: true,
          required: false,
          options: ctx.branches
            .filter((b) => b.id !== branch)
            .map((b) => ({ value: b.id, label: b.name })),
          title: "Destination branch (transfers)",
        },
        {
          key: "destination_ingredient_id",
          type: "number",
          required: false,
          title: "Destination ingredient ID (transfers)",
          hint: "Find this ID in the destination branch’s ingredient table.",
        },
      ];
      save = (b) =>
        mutate("/inventory/movements", {
          ...b,
          idempotency_key: edit.idempotency_key,
        });
    }
    if (module === "reservations") {
      fields = [
        { key: "name" },
        { key: "phone" },
        pick("table_id", "tables", "Table"),
        { key: "party_size", type: "number", min: 1, max: 100, default: 2 },
        { key: "starts_at", type: "datetime-local" },
        {
          key: "status",
          type: "select",
          default: "confirmed",
          options: [
            "confirmed",
            "seated",
            "completed",
            "cancelled",
            "no_show",
            "waitlist",
          ],
        },
        { key: "notes", type: "textarea", required: false },
        {
          key: "notify_consent",
          type: "boolean",
          title: "Guest agrees to WhatsApp reservation updates",
        },
      ];
      fields.find((f) => f.key === "table_id").required = false;
      save = (b) =>
        mutate(
          "/reservations" + (edit.id ? "/" + edit.id : ""),
          { ...b, table_id: b.table_id || null },
          edit.id ? "PATCH" : "POST",
        );
    }
    if (module === "cash") {
      fields =
        edit.action === "open"
          ? [
              {
                key: "opening_minor",
                type: "money",
                title: "Opening cash float",
              },
            ]
          : edit.action === "close"
            ? [{ key: "counted_minor", type: "money", title: "Counted cash" }]
            : [
                {
                  key: "amount_minor",
                  type: "money",
                  min: -10000000,
                  title: "Cash in / out",
                  hint: "Positive for cash in; negative for cash out.",
                },
                { key: "reason" },
              ];
      save = (b) => mutate("/cash/" + edit.action, b);
    }
    if (module === "attendance") {
      fields = [
        { key: "clock_in", type: "datetime-local" },
        { key: "clock_out", type: "datetime-local" },
        { key: "break_seconds", type: "number", min: 0 },
        { key: "reason", title: "Correction reason" },
      ];
      save = (b) =>
        mutate(
          "/attendance/" + edit.id,
          { ...b, user_id: edit.user_id },
          "PATCH",
        );
    }
    if (module === "staff" && tab === "staff") {
      fields = [
        { key: "name" },
        { key: "email", type: "email" },
        {
          key: "role",
          type: "select",
          options:
            ctx.user.role === "owner"
              ? ["manager", "cashier", "waiter", "kitchen", "inventory"]
              : ["cashier", "waiter", "kitchen", "inventory"],
        },
        {
          key: "password",
          type: "password",
          required: !edit.id,
          hint: "12–72 bytes. Leave blank on edit to keep the password.",
        },
        { key: "is_active", type: "boolean", default: true },
        {
          key: "branch_ids",
          type: "multiselect",
          default: [branch],
          title: "Assigned branches",
          hint: "Use Ctrl / Command to select multiple branches.",
          options: ctx.branches.map((b) => ({ value: b.id, label: b.name })),
        },
      ];
      save = (b) =>
        mutate(
          "/staff" + (edit.id ? "/" + edit.id : ""),
          b,
          edit.id ? "PATCH" : "POST",
        );
    }
    if (module === "staff" && tab === "shifts") {
      fields = [
        pick("user_id", "users", "Staff member"),
        { key: "starts_at", type: "datetime-local" },
        { key: "ends_at", type: "datetime-local" },
        { key: "notes", type: "textarea", required: false },
      ];
      save = (b) => mutate("/shifts", b);
    }
  }
  const views =
    module === "inventory"
      ? [
          ["ingredients", "Ingredients"],
          ["recipes", "Recipes"],
          ["movements", "Stock movements"],
        ]
      : module === "purchases"
        ? [
            ["purchases", "Purchase orders"],
            ["suppliers", "Suppliers"],
          ]
        : module === "staff"
          ? [
              ["staff", "Staff"],
              ...(ctx.plan.features.includes("attendance")
                ? [["shifts", "Scheduled shifts"]]
                : []),
            ]
          : null;
  return (
    <>
      {views && <Tabs items={views} value={tab} onChange={setTab} />}
      <ErrorBox error={error || loadError} />
      {["ingredients", "recipes", "suppliers"].includes(tab) ? (
        <Resources
          key={tab}
          ctx={ctx}
          resource={tab}
          subtitle={
            tab === "ingredients"
              ? "Opening balances and all stock changes are recorded through Stock movements."
              : undefined
          }
        />
      ) : (
        <>
          <Heading
            title={names[module]}
            subtitle={
              module === "attendance"
                ? "Record working time and breaks at this branch."
                : undefined
            }
          >
            {module === "cash" ? (
              <>
                {!data?.open ? (
                  <button onClick={() => setEdit({ action: "open" })}>
                    Open cash shift
                  </button>
                ) : (
                  <>
                    <button
                      className="secondary"
                      onClick={() => setEdit({ action: "movement" })}
                    >
                      Cash in / out
                    </button>
                    <button onClick={() => setEdit({ action: "close" })}>
                      Close & count
                    </button>
                  </>
                )}
              </>
            ) : module === "attendance" ? (
              <a
                className="button secondary"
                href={`/api/v1/attendance.csv?branch_id=${branch}`}
              >
                Export attendance
              </a>
            ) : (
              <button onClick={() => setEdit({ idempotency_key: key() })}>
                <Plus size={16} />
                {module === "inventory"
                  ? "Record stock movement"
                  : module === "reservations"
                    ? "New reservation"
                    : module === "purchases"
                      ? "New purchase order"
                      : tab === "shifts"
                        ? "Schedule shift"
                        : "Add staff member"}
              </button>
            )}
          </Heading>
          {!data && !loadError ? (
            <Loading />
          ) : (
            <>
              {module === "inventory" && (
                <div className="card">
                  <DataTable
                    rows={data}
                    columns={[
                      { key: "id" },
                      {
                        key: "ingredient_id",
                        title: "Ingredient",
                        render: (r) => ingredientName(r.ingredient_id),
                      },
                      { key: "kind", render: (r) => <Badge>{r.kind}</Badge> },
                      { key: "quantity" },
                      { key: "reason" },
                      {
                        key: "created_at",
                        render: (r) =>
                          datetime(r.created_at, ctx.branch.timezone),
                      },
                    ]}
                  />
                </div>
              )}
              {module === "purchases" && (
                <div className="card">
                  <DataTable
                    rows={data}
                    columns={[
                      { key: "id", title: "PO" },
                      {
                        key: "supplier_id",
                        title: "Supplier",
                        render: (r) =>
                          lookups?.suppliers?.find(
                            (s) => s.id === r.supplier_id,
                          )?.name || r.supplier_id,
                      },
                      {
                        key: "lines",
                        title: "Items",
                        render: (r) =>
                          r.lines
                            .map((l) => `${l.quantity} ${l.unit} ${l.name}`)
                            .join(", "),
                      },
                      {
                        key: "total_minor",
                        title: "Total",
                        render: (r) => money(r.total_minor, currency),
                      },
                      {
                        key: "status",
                        render: (r) => <Badge>{r.status}</Badge>,
                      },
                    ]}
                    actions={(r) =>
                      r.status === "ordered" && (
                        <button
                          disabled={busy}
                          className="secondary"
                          onClick={() => {
                            if (
                              confirm(
                                `Receive every line of purchase order #${r.id} into stock?`,
                              )
                            )
                              action("/purchases/" + r.id + "/receive", {});
                          }}
                        >
                          Receive
                        </button>
                      )
                    }
                  />
                </div>
              )}
              {module === "reservations" && (
                <div className="card">
                  <DataTable
                    rows={data}
                    columns={[
                      { key: "name", title: "Guest" },
                      { key: "party_size", title: "Party" },
                      {
                        key: "table_id",
                        title: "Table",
                        render: (r) =>
                          lookups?.tables?.find((t) => t.id === r.table_id)
                            ?.name || "Waitlist",
                      },
                      {
                        key: "starts_at",
                        title: "Time",
                        render: (r) =>
                          datetime(r.starts_at, ctx.branch.timezone),
                      },
                      {
                        key: "status",
                        render: (r) => <Badge>{r.status}</Badge>,
                      },
                      { key: "phone" },
                    ]}
                    actions={(r) => (
                      <button
                        className="text-button"
                        onClick={() => setEdit(r)}
                      >
                        Manage
                      </button>
                    )}
                  />
                </div>
              )}
              {module === "cash" && (
                <>
                  <div className="metrics">
                    <Metric
                      title="Your cash shift"
                      value={data?.open ? "Open" : "Closed"}
                    />
                    <Metric
                      title="Expected in drawer"
                      value={money(data?.expected_minor, currency)}
                    />
                    <Metric
                      title="Opening float"
                      value={money(data?.open?.opening_minor, currency)}
                    />
                  </div>
                  <div className="card">
                    <div className="card-head">
                      <h2>Your register history</h2>
                    </div>
                    <DataTable
                      rows={data?.history}
                      columns={[
                        { key: "id", title: "Shift" },
                        {
                          key: "created_at",
                          title: "Opened",
                          render: (r) =>
                            datetime(r.created_at, ctx.branch.timezone),
                        },
                        {
                          key: "closed_at",
                          title: "Closed",
                          render: (r) =>
                            datetime(r.closed_at, ctx.branch.timezone),
                        },
                        {
                          key: "expected_minor",
                          title: "Expected",
                          render: (r) => money(r.expected_minor, currency),
                        },
                        {
                          key: "counted_minor",
                          title: "Counted",
                          render: (r) => money(r.counted_minor, currency),
                        },
                        {
                          key: "variance_minor",
                          title: "Variance",
                          render: (r) => money(r.variance_minor, currency),
                        },
                      ]}
                    />
                  </div>
                </>
              )}
              {module === "attendance" && (
                <>
                  <div className="card attendance-actions">
                    <div>
                      <h2>
                        {data?.some(
                          (a) => a.user_id === ctx.user.id && !a.clock_out,
                        )
                          ? "You are clocked in"
                          : "Start your shift"}
                      </h2>
                      <p>Time is recorded by the server.</p>
                    </div>
                    <div className="actions wrap">
                      {["in", "break", "resume", "out"].map((actionName) => (
                        <button
                          key={actionName}
                          disabled={busy}
                          className={actionName === "in" ? "" : "secondary"}
                          onClick={() =>
                            action("/attendance", { action: actionName })
                          }
                        >
                          {label(
                            actionName === "in"
                              ? "clock in"
                              : actionName === "out"
                                ? "clock out"
                                : actionName,
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="card">
                    <DataTable
                      rows={data}
                      columns={[
                        {
                          key: "user_id",
                          title: "Staff",
                          render: (r) => userName(r.user_id),
                        },
                        {
                          key: "clock_in",
                          render: (r) =>
                            datetime(r.clock_in, ctx.branch.timezone),
                        },
                        {
                          key: "clock_out",
                          render: (r) =>
                            datetime(r.clock_out, ctx.branch.timezone),
                        },
                        {
                          key: "break_seconds",
                          title: "Break minutes",
                          render: (r) => Math.round(r.break_seconds / 60),
                        },
                        { key: "correction_reason" },
                      ]}
                      actions={
                        ["owner", "manager"].includes(ctx.user.role)
                          ? (r) =>
                              r.clock_out && (
                                <button
                                  className="text-button"
                                  onClick={() => setEdit(r)}
                                >
                                  Correct
                                </button>
                              )
                          : undefined
                      }
                    />
                  </div>
                </>
              )}
              {module === "staff" && (
                <div className="card">
                  {tab === "staff" ? (
                    <DataTable
                      rows={data}
                      columns={[
                        { key: "name" },
                        { key: "email" },
                        { key: "role", render: (r) => <Badge>{r.role}</Badge> },
                        {
                          key: "is_active",
                          title: "Status",
                          render: (r) => (
                            <Badge>{r.is_active ? "active" : "inactive"}</Badge>
                          ),
                        },
                        {
                          key: "branch_ids",
                          title: "Branches",
                          render: (r) =>
                            r.branch_ids
                              .map(
                                (id) =>
                                  ctx.branches.find((b) => b.id === id)?.name ||
                                  id,
                              )
                              .join(", "),
                        },
                      ]}
                      actions={(r) =>
                        r.role !== "owner" && (
                          <button
                            className="text-button"
                            onClick={() => setEdit(r)}
                          >
                            Edit access
                          </button>
                        )
                      }
                    />
                  ) : (
                    <DataTable
                      rows={shifts}
                      columns={[
                        {
                          key: "user_id",
                          title: "Staff",
                          render: (r) => userName(r.user_id),
                        },
                        {
                          key: "starts_at",
                          render: (r) =>
                            datetime(r.starts_at, ctx.branch.timezone),
                        },
                        {
                          key: "ends_at",
                          render: (r) =>
                            datetime(r.ends_at, ctx.branch.timezone),
                        },
                        { key: "notes" },
                      ]}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
      {edit &&
        (module === "purchases" ? (
          <PurchaseEditor
            ctx={ctx}
            lookups={lookups}
            onClose={() => setEdit(null)}
            onSave={(b) => mutate("/purchases", b)}
          />
        ) : (
          <Editor
            title={
              module === "cash"
                ? label(edit.action) + " cash shift"
                : module === "attendance"
                  ? "Correct attendance"
                  : edit.id
                    ? "Edit record"
                    : "Add record"
            }
            initial={initial}
            fields={fields}
            branch={branch}
            zone={ctx.branch.timezone}
            onClose={() => setEdit(null)}
            onSave={save}
          />
        ))}
    </>
  );
}
function PurchaseEditor({ ctx, lookups, onClose, onSave }) {
  const [supplier, setSupplier] = useState(""),
    [lines, setLines] = useState([
      { ingredient_id: "", quantity: 1, cost_minor: 0 },
    ]),
    [notes, setNotes] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  const change = (index, k, v) =>
    setLines((l) => l.map((x, i) => (i === index ? { ...x, [k]: v } : x)));
  return (
    <Modal title="Create purchase order" onClose={onClose} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSave({ supplier_id: Number(supplier), lines, notes });
            onClose();
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={error} />
        <Field label="Supplier">
          <select
            value={supplier}
            required
            onChange={(e) => setSupplier(e.target.value)}
          >
            <option value="">Choose supplier</option>
            {lookups?.suppliers?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        {lines.map((l, i) => (
          <div key={i} className="purchase-line">
            <Field label="Ingredient">
              <select
                required
                value={l.ingredient_id}
                onChange={(e) =>
                  change(i, "ingredient_id", Number(e.target.value))
                }
              >
                <option value="">Choose ingredient</option>
                {lookups?.ingredients?.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.unit})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quantity">
              <input
                type="number"
                min=".001"
                step=".001"
                required
                value={l.quantity}
                onChange={(e) => change(i, "quantity", e.target.value)}
              />
            </Field>
            <Field
              label="Cost per stock unit"
              hint="Minor units (100 = 1 currency unit)"
            >
              <input
                type="number"
                min="0"
                step=".0001"
                value={l.cost_minor}
                required
                onChange={(e) => change(i, "cost_minor", e.target.value)}
              />
            </Field>
            <button
              type="button"
              className="text-button"
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="secondary"
          onClick={() =>
            setLines((l) => [
              ...l,
              { ingredient_id: "", quantity: 1, cost_minor: 0 },
            ])
          }
        >
          Add line
        </button>
        <Field label="Notes">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="form-footer">
          <button disabled={busy}>
            {busy ? "Saving…" : "Create purchase order"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
