import { useState } from "react";
import { api, money, datetime, label } from "../lib/client";
import {
  Heading,
  useData,
  Loading,
  ErrorBox,
  Editor,
  DataTable,
  Badge,
  Modal,
  Field,
} from "./ui";
import Resources, { Tabs } from "./Resources";
export default function Management({ ctx, module }) {
  const [tab, setTab] = useState("branch"),
    [refresh, bump] = useState(0),
    [edit, setEdit] = useState(null),
    [error, setError] = useState(null);
  const { data, error: loadError } = useData(
    module === "notifications" ? "/notifications" : "/settings",
    ctx.branch.id,
    refresh,
  );
  const { data: audit } = useData(
    module === "settings" && tab === "audit" ? "/audit" : null,
    ctx.branch.id,
    refresh,
  );
  async function save(path, b, method = "PATCH") {
    await api(path, { method, body: b, branch: ctx.branch.id });
    bump((n) => n + 1);
  }
  let fields = [],
    initial = {};
  if (edit === "branch") {
    initial = data.branch;
    fields = [
      { key: "name" },
      { key: "address" },
      { key: "phone", required: false },
      {
        key: "timezone",
        hint: "IANA timezone, such as Asia/Karachi or America/New_York",
      },
      { key: "opens_at", type: "time" },
      { key: "closes_at", type: "time" },
      {
        key: "tax_bps",
        type: "number",
        min: 0,
        max: 10000,
        title: "Tax basis points",
        hint: "100 basis points = 1%",
      },
      {
        key: "service_bps",
        type: "number",
        min: 0,
        max: 10000,
        title: "Service basis points",
      },
      { key: "reservation_minutes", type: "number", min: 15, max: 360 },
      { key: "reservation_buffer", type: "number", min: 0, max: 120 },
      {
        key: "slot_minutes",
        type: "select",
        numeric: true,
        options: [15, 30, 60],
      },
      { key: "lead_minutes", type: "number", min: 0, max: 1440 },
      { key: "online_ordering", type: "boolean" },
      { key: "table_ordering", type: "boolean" },
      { key: "receipt_footer", required: false },
    ];
  }
  if (edit === "password")
    fields = [
      { key: "current_password", type: "password" },
      {
        key: "password",
        type: "password",
        title: "New password (12–72 bytes)",
      },
    ];
  if (edit === "add-branch")
    fields = [
      { key: "name" },
      {
        key: "slug",
        hint: "Unique lowercase letters, numbers and hyphens; used in the public menu URL.",
      },
    ];
  if (module === "notifications")
    return (
      <>
        <Heading
          title="Notifications"
          subtitle="Delivery status and development messages."
        />
        <ErrorBox error={error || loadError} />
        <div className="card">
          {!data ? (
            <Loading />
          ) : (
            <DataTable
              rows={data}
              columns={[
                { key: "channel" },
                { key: "recipient" },
                {
                  key: "payload",
                  title: "Message",
                  render: (r) => (
                    <span className="message-text">{r.payload.text}</span>
                  ),
                },
                { key: "status", render: (r) => <Badge>{r.status}</Badge> },
                { key: "attempts" },
                { key: "last_error", title: "Delivery issue" },
              ]}
              actions={(r) =>
                r.status === "failed" && (
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await save(
                          "/notifications/" + r.id + "/retry",
                          {},
                          "POST",
                        );
                      } catch (e) {
                        setError(e);
                      }
                    }}
                  >
                    Retry
                  </button>
                )
              }
            />
          )}
        </div>
        <p className="muted">
          Messages marked “Development” are stored here for testing and are not
          sent. Live delivery requires configured WhatsApp or email credentials.
        </p>
      </>
    );
  return (
    <>
      <Heading
        title="Settings"
        subtitle="Manage your branch, subscription and account."
      />
      <Tabs
        items={[
          ["branch", "Branch"],
          ["delivery", "Delivery zones"],
          ["loyalty", "Loyalty"],
          ["subscription", "Subscription"],
          ["security", "Security"],
          ["audit", "Audit log"],
        ]}
        value={tab}
        onChange={setTab}
      />
      <ErrorBox error={error || loadError} />
      {!data ? (
        <Loading />
      ) : tab === "delivery" ? (
        <Resources ctx={ctx} resource="delivery_zones" />
      ) : tab === "branch" ? (
        <div className="card padded">
          <div className="heading">
            <div>
              <h2>{data.branch.name}</h2>
              <p>{data.branch.address}</p>
            </div>
            <button onClick={() => setEdit("branch")}>Edit branch</button>
          </div>
          <dl className="settings-list">
            <dt>Public menu</dt>
            <dd>
              <a
                href={"/menu/" + data.branch.slug}
                target="_blank"
                rel="noreferrer"
              >
                Open digital menu
              </a>
            </dd>
            <dt>Opening hours</dt>
            <dd>
              {data.branch.opens_at} – {data.branch.closes_at}
            </dd>
            <dt>Timezone</dt>
            <dd>{data.branch.timezone}</dd>
            <dt>Tax / service</dt>
            <dd>
              {data.branch.tax_bps / 100}% / {data.branch.service_bps / 100}%
            </dd>
            <dt>Reservation duration</dt>
            <dd>
              {data.branch.reservation_minutes} minutes +{" "}
              {data.branch.reservation_buffer} minute buffer
            </dd>
            <dt>Ordering</dt>
            <dd>
              {data.branch.online_ordering
                ? "Accepting online orders"
                : "Online orders paused"}
            </dd>
          </dl>
          <button className="secondary" onClick={() => setEdit("add-branch")}>
            Add a branch
          </button>
        </div>
      ) : tab === "subscription" ? (
        <>
          <div className="card padded">
            <h2>{label(data.tenant.plan)} subscription</h2>
            <Badge>{data.tenant.subscription_status}</Badge>
            <p>
              Valid until:{" "}
              {datetime(data.tenant.subscription_until, ctx.branch.timezone)}
            </p>
            <p>
              Contact the platform administrator to change plans or renew.
              Subscription payments are managed outside this application.
            </p>
          </div>
          <div className="plans">
            {data.plans.map((p) => (
              <div className="card padded" key={p.id}>
                <span className="eyebrow">{label(p.id)}</span>
                <h2>
                  {money(p.price_cents, "USD")}
                  {p.id === "enterprise" ? "+" : ""}
                  <small> / month</small>
                </h2>
                <p>
                  {p.branch_limit} branches · {p.user_limit} staff accounts
                </p>
                <p>{p.features.map(label).join(" · ")}</p>
              </div>
            ))}
          </div>
        </>
      ) : tab === "security" ? (
        <div className="card padded">
          <h2>Password & sessions</h2>
          <p>
            Changing your password signs out every session for your account.
          </p>
          <button onClick={() => setEdit("password")}>Change password</button>
        </div>
      ) : tab === "loyalty" ? (
        ctx.plan.features.includes("loyalty") ? (
          <LoyaltySettings
            ctx={ctx}
            tenant={data.tenant}
            onSave={(b) => save("/loyalty-settings", b)}
          />
        ) : (
          <p className="notice">
            Loyalty is available on Pro and Enterprise plans.
          </p>
        )
      ) : (
        <div className="card">
          <DataTable
            rows={audit}
            columns={[
              {
                key: "created_at",
                title: "Time",
                render: (r) => datetime(r.created_at, ctx.branch.timezone),
              },
              { key: "user_id", title: "User" },
              { key: "action" },
              { key: "entity" },
              { key: "entity_id", title: "Record" },
            ]}
          />
        </div>
      )}
      {edit && (
        <Editor
          title={
            edit === "branch"
              ? "Branch settings"
              : edit === "password"
                ? "Change password"
                : "Add branch"
          }
          initial={initial}
          fields={fields}
          onClose={() => setEdit(null)}
          onSave={async (b) => {
            try {
              await save(
                edit === "branch"
                  ? "/settings"
                  : edit === "password"
                    ? "/auth/password"
                    : "/branches",
                b,
                edit === "branch" ? "PATCH" : "POST",
              );
              if (edit === "password") location.assign("/login");
              if (edit === "add-branch") location.reload();
            } catch (e) {
              throw e;
            }
          }}
        />
      )}
    </>
  );
}
function LoyaltySettings({ ctx, tenant, onSave }) {
  const [values, setValues] = useState({
      loyalty_earn_per_minor: tenant.loyalty_earn_per_minor,
      loyalty_point_value_minor: tenant.loyalty_point_value_minor,
      loyalty_expiry_days: tenant.loyalty_expiry_days,
    }),
    [tiers, setTiers] = useState(
      typeof tenant.loyalty_tiers === "string"
        ? JSON.parse(tenant.loyalty_tiers)
        : tenant.loyalty_tiers || [],
    ),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  return (
    <form
      className="card padded"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSave({ ...values, loyalty_tiers: tiers });
          setSaved(true);
        } catch (e) {
          setError(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Loyalty rules</h2>
      <p>
        Points are earned when a fully paid order is completed. Expired points
        cannot be redeemed.
      </p>
      <ErrorBox error={error} />
      <div className="form-grid">
        {[
          [
            "loyalty_earn_per_minor",
            "Spend required for one point (minor units)",
          ],
          ["loyalty_point_value_minor", "Value of one point (minor units)"],
          ["loyalty_expiry_days", "Point validity in days"],
        ].map(([k, name]) => (
          <Field key={k} label={name}>
            <input
              type="number"
              min="1"
              required
              value={values[k]}
              onChange={(e) => {
                setSaved(false);
                setValues((v) => ({ ...v, [k]: Number(e.target.value) }));
              }}
            />
          </Field>
        ))}
      </div>
      <h3>Membership tiers</h3>
      {tiers.map((t, i) => (
        <div className="form-grid" key={i}>
          <Field label="Tier name">
            <input
              value={t.name}
              required
              onChange={(e) =>
                setTiers((a) =>
                  a.map((v, n) =>
                    n === i ? { ...v, name: e.target.value } : v,
                  ),
                )
              }
            />
          </Field>
          <Field label="Lifetime net earned points">
            <input
              type="number"
              min="0"
              value={t.points}
              onChange={(e) =>
                setTiers((a) =>
                  a.map((v, n) =>
                    n === i ? { ...v, points: Number(e.target.value) } : v,
                  ),
                )
              }
            />
          </Field>
        </div>
      ))}
      <div className="actions">
        <button
          className="secondary"
          type="button"
          disabled={tiers.length >= 10}
          onClick={() =>
            setTiers((a) => [...a, { name: "New tier", points: 0 }])
          }
        >
          Add tier
        </button>
        <button disabled={busy}>
          {busy ? "Saving…" : "Save loyalty rules"}
        </button>
        {saved && <span className="success">Saved</span>}
      </div>
    </form>
  );
}
