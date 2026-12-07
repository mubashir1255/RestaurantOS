import { useState } from "react";
import { useRouter } from "next/router";
import { useData, Loading, ErrorBox } from "../../components/ui";
import { money, datetime, label } from "../../lib/client";
export default function Receipt() {
  const router = useRouter(),
    [paper, setPaper] = useState("thermal");
  const { data: o, error } = useData(
    router.query.id && router.query.branch
      ? "/orders/" + router.query.id
      : null,
    router.query.branch,
  );
  const { data: profile } = useData("/auth/me");
  const branch = profile?.branches.find(
    (b) => b.id === Number(router.query.branch),
  );
  return (
    <main className={"receipt-page " + paper}>
      <div className="print-controls">
        <button onClick={() => window.print()}>Print receipt</button>
        <select
          aria-label="Paper size"
          value={paper}
          onChange={(e) => setPaper(e.target.value)}
        >
          <option value="thermal">80 mm receipt</option>
          <option value="a4">A4</option>
        </select>
      </div>
      <ErrorBox error={error} />
      {o && branch ? (
        <article className="receipt">
          <header>
            <h1>{branch.name}</h1>
            <p>
              {branch.address}
              <br />
              {branch.phone}
            </p>
            <h2>Receipt #{o.id}</h2>
            <p>
              {datetime(o.created_at, branch.timezone)}
              <br />
              {label(o.channel)} · {o.customer_name}
            </p>
          </header>
          <table>
            <tbody>
              {o.items.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.quantity} × {i.name}
                    <small>{i.options.map((x) => x.name).join(", ")}</small>
                  </td>
                  <td>{money(i.line_minor, o.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="receipt-totals">
            {[
              ["Subtotal", o.subtotal_minor],
              ["Discount", -o.discount_minor],
              ["Tax", o.tax_minor],
              ["Service", o.service_minor],
              ["Delivery", o.delivery_minor],
              ["Total", o.total_minor],
              ["Net collected", o.paid_minor],
              ["Balance", o.total_minor - o.paid_minor],
            ].map(([title, n]) => (
              <div key={title}>
                <span>{title}</span>
                <strong>{money(n, o.currency)}</strong>
              </div>
            ))}
          </div>
          <p className="center">{branch.receipt_footer}</p>
          <small className="center block">
            RestaurantOS · {label(o.status)}
          </small>
        </article>
      ) : (
        !error && <Loading />
      )}
    </main>
  );
}
