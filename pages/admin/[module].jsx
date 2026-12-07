import { useState } from "react";
import { useRouter } from "next/router";
import Frame from "../../components/Frame";
import Dashboard from "../../components/Dashboard";
import Resources, { Tabs } from "../../components/Resources";
import Orders from "../../components/Orders";
import Ordering from "../../components/Ordering";
import Operations from "../../components/Operations";
import Management from "../../components/Management";
import { Heading, useData, Loading, ErrorBox } from "../../components/ui";
function Screen({ ctx, module }) {
  const [tab, setTab] = useState(
      module === "menu" ? "menu_items" : "customers",
    ),
    router = useRouter();
  const needed = {
    inventory: "inventory",
    purchases: "inventory",
    attendance: "attendance",
    reports: "reports",
  }[module];
  if (needed && !ctx.plan.features.includes(needed))
    return (
      <>
        <Heading title="Upgrade your workspace" />
        <div className="card padded">
          <h2>
            {module === "attendance"
              ? "Attendance"
              : module === "reports"
                ? "Advanced reports"
                : "Inventory management"}
          </h2>
          <p>
            This feature is available on Pro and Enterprise plans. Ask your
            restaurant owner about upgrading.
          </p>
        </div>
      </>
    );
  if (module === "dashboard" || module === "reports")
    return <Dashboard ctx={ctx} reports={module === "reports"} />;
  if (module === "orders" || module === "kitchen")
    return <Orders ctx={ctx} kitchen={module === "kitchen"} />;
  if (module === "pos") return <POS ctx={ctx} />;
  if (["menu", "customers"].includes(module)) {
    const items =
      module === "menu"
        ? [
            ["menu_items", "Menu items"],
            ["categories", "Categories"],
            ["menu_options", "Sizes & extras"],
            ...(ctx.plan.features.includes("loyalty")
              ? [["coupons", "Coupons"]]
              : []),
          ]
        : [
            ["customers", "Customers"],
            ["feedback", "Guest feedback"],
          ];
    return (
      <>
        <Tabs items={items} value={tab} onChange={setTab} />
        <Resources key={tab} ctx={ctx} resource={tab} />
      </>
    );
  }
  if (module === "tables")
    return (
      <Resources
        ctx={ctx}
        resource="tables"
        title="Tables & QR codes"
        subtitle="Manage seating and print a scannable menu code for each table."
      />
    );
  if (
    [
      "inventory",
      "purchases",
      "reservations",
      "cash",
      "attendance",
      "staff",
    ].includes(module)
  )
    return <Operations ctx={ctx} module={module} />;
  return <Management ctx={ctx} module={module} />;
}
function POS({ ctx }) {
  const router = useRouter(),
    { data, error } = useData("/lookups", ctx.branch.id);
  return (
    <>
      <Heading
        title="Point of sale"
        subtitle="Build an order, choose a table and send it to the kitchen."
      />
      <ErrorBox error={error} />
      {data ? (
        <Ordering
          ctx={ctx}
          menu={data}
          onSuccess={(order) => router.push("/admin/orders?order=" + order.id)}
        />
      ) : (
        <Loading />
      )}
    </>
  );
}
export default function Admin() {
  const router = useRouter();
  if (!router.isReady) return <Loading />;
  const module = String(router.query.module);
  return (
    <Frame module={module}>
      {(ctx) => (
        <Screen key={module + ":" + ctx.branch.id} ctx={ctx} module={module} />
      )}
    </Frame>
  );
}
