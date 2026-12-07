import { useEffect, useState } from "react";
import { api, money, label, localInput } from "../lib/client";
import {
  Heading,
  useData,
  Loading,
  ErrorBox,
  DataTable,
  Badge,
  Editor,
} from "../components/ui";
export default function Platform() {
  const [ready, setReady] = useState(false),
    [refresh, bump] = useState(0),
    [edit, setEdit] = useState(null),
    [error, setError] = useState(null);
  useEffect(() => {
    api("/auth/me")
      .then((p) => {
        if (p.user.role !== "superadmin") location.assign("/");
        else setReady(true);
      })
      .catch(setError);
  }, []);
  const { data, error: loadError } = useData(
    ready ? "/platform/tenants" : null,
    null,
    refresh,
  );
  const planOptions = ["basic", "pro", "enterprise"];
  let fields = [];
  if (edit?.type === "tenant")
    fields = [
      { key: "name" },
      { key: "slug" },
      { key: "plan", type: "select", default: "basic", options: planOptions },
      { key: "currency", default: "PKR" },
      { key: "owner_name" },
      { key: "owner_email", type: "email" },
      { key: "owner_password", type: "password", hint: "12–72 bytes" },
    ];
  if (edit?.type === "subscription")
    fields = [
      { key: "plan", type: "select", options: planOptions },
      {
        key: "subscription_status",
        type: "select",
        options: ["trial", "active", "past_due", "suspended", "cancelled"],
      },
      {
        key: "subscription_until",
        type: "datetime-local",
        required: false,
        title: "Valid until (UTC; blank for no expiry)",
      },
      {
        key: "custom_price_cents",
        type: "money",
        title: "Custom monthly USD price (0 uses plan price)",
      },
    ];
  if (edit?.type === "plan")
    fields = [
      { key: "price_cents", type: "money", title: "Monthly USD price" },
      { key: "branch_limit", type: "number", min: 1 },
      { key: "user_limit", type: "number", min: 1 },
    ];
  return (
    <main className="platform-page">
      <Heading
        title="RestaurantOS platform"
        subtitle="Restaurant accounts and manually managed subscriptions."
      >
        <button onClick={() => setEdit({ type: "tenant" })}>
          Create restaurant
        </button>
        <button
          className="secondary"
          onClick={async () => {
            await api("/auth/logout", { method: "POST" });
            location.assign("/login");
          }}
        >
          Sign out
        </button>
      </Heading>
      <ErrorBox error={error || loadError} />
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="card">
            <DataTable
              rows={data.tenants}
              columns={[
                { key: "name" },
                { key: "slug" },
                { key: "plan", render: (r) => <Badge>{r.plan}</Badge> },
                {
                  key: "subscription_status",
                  render: (r) => <Badge>{r.subscription_status}</Badge>,
                },
                { key: "currency" },
              ]}
              actions={(r) => (
                <button
                  className="text-button"
                  onClick={() => setEdit({ ...r, type: "subscription" })}
                >
                  Manage subscription
                </button>
              )}
            />
          </div>
          <h2>Plan catalogue</h2>
          <div className="plans">
            {data.plans.map((p) => (
              <div className="card padded" key={p.id}>
                <h2>{label(p.id)}</h2>
                <strong>
                  {money(p.price_cents, "USD")}
                  {p.id === "enterprise" ? "+" : ""} / month
                </strong>
                <p>
                  {p.branch_limit} branches · {p.user_limit} staff
                </p>
                <p>{p.features.map(label).join(", ")}</p>
                <button
                  className="secondary"
                  onClick={() => setEdit({ ...p, type: "plan" })}
                >
                  Edit plan
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {edit && (
        <Editor
          title={
            edit.type === "tenant"
              ? "Create restaurant"
              : edit.type === "plan"
                ? "Edit plan pricing & limits"
                : "Manage subscription"
          }
          fields={fields}
          initial={edit}
          zone="UTC"
          onClose={() => setEdit(null)}
          onSave={async (b) => {
            if (edit.type === "subscription")
              b.subscription_until = b.subscription_until
                ? b.subscription_until + "Z"
                : null;
            if (edit.type === "plan") b.features = edit.features;
            await api(
              "/platform/" +
                (edit.type === "tenant"
                  ? "tenants"
                  : edit.type === "plan"
                    ? "plans/" + edit.id
                    : "tenants/" + edit.id),
              { method: edit.type === "tenant" ? "POST" : "PATCH", body: b },
            );
            bump((n) => n + 1);
          }}
        />
      )}
    </main>
  );
}
