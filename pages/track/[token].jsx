import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { ChefHat, CheckCircle2 } from "lucide-react";
import {
  useData,
  Loading,
  ErrorBox,
  Badge,
  DataTable,
} from "../../components/ui";
import { money, label, datetime } from "../../lib/client";
export default function Track() {
  const router = useRouter(),
    [refresh, bump] = useState(0);
  const { data, error } = useData(
    router.query.token ? "/public/track/" + router.query.token : null,
    null,
    refresh,
  );
  useEffect(() => {
    const t = setInterval(() => bump((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);
  return (
    <main className="tracking standalone">
      <ErrorBox error={error} />
      {data ? (
        <div className="card padded">
          <div className="track-icon">
            <ChefHat size={32} />
          </div>
          <span className="eyebrow">{data.branch.name}</span>
          <h1>Order #{data.id}</h1>
          <Badge>{data.status}</Badge>
          <p>
            {["cancelled", "rejected"].includes(data.status)
              ? "Please contact the restaurant if you need help."
              : ["served", "picked_up", "delivered"].includes(data.status)
                ? "Thanks for ordering with us. Enjoy your meal!"
                : "Your order is with our team. This page updates automatically."}
          </p>
          {data.scheduled_at && (
            <p>
              Scheduled for {datetime(data.scheduled_at, data.branch.timezone)}
            </p>
          )}
          <DataTable
            rows={data.items}
            columns={[
              { key: "name", title: "Item" },
              { key: "quantity", title: "Qty" },
              {
                key: "line_minor",
                title: "Amount",
                render: (r) => money(r.line_minor, data.currency),
              },
            ]}
          />
          <div className="cart-total">
            <strong>Total</strong>
            <strong>{money(data.total_minor, data.currency)}</strong>
          </div>
          <p>Payment is collected by the restaurant.</p>
          <a className="button secondary" href={"tel:" + data.branch.phone}>
            Call restaurant
          </a>
        </div>
      ) : (
        !error && <Loading />
      )}
    </main>
  );
}
