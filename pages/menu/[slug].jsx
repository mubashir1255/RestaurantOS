import { useState } from "react";
import { useRouter } from "next/router";
import Head from "next/head";
import { UtensilsCrossed, MapPin, Clock, Phone } from "lucide-react";
import { api, datetime } from "../../lib/client";
import { useData, Loading, ErrorBox, Editor } from "../../components/ui";
import Ordering from "../../components/Ordering";
export default function PublicMenu() {
  const router = useRouter(),
    slug = router.query.slug,
    table = router.query.table,
    [edit, setEdit] = useState(null),
    [message, setMessage] = useState("");
  const { data, error } = useData(
    slug
      ? `/public/menu/${slug}?table=${encodeURIComponent(table || "")}`
      : null,
  );
  if (error)
    return (
      <main className="standalone">
        <ErrorBox error={error} />
      </main>
    );
  if (!data) return <Loading />;
  const b = data.branch;
  return (
    <div className="public-menu">
      <Head>
        <title>{b.name} · Digital menu</title>
      </Head>
      <header className="public-header">
        <div className="brand">
          <span className="brand-mark">
            <UtensilsCrossed />
          </span>
          {b.name}
        </div>
        <div className="actions">
          <button className="secondary" onClick={() => setEdit("reservation")}>
            Reserve a table
          </button>
          <button className="text-button" onClick={() => setEdit("feedback")}>
            Give feedback
          </button>
        </div>
      </header>
      <div className="menu-intro">
        <span className="eyebrow">FRESH FROM OUR KITCHEN</span>
        <h1>Good food. Your way.</h1>
        <div className="restaurant-info">
          <span>
            <MapPin size={16} />
            {b.address}
          </span>
          <span>
            <Clock size={16} />
            {b.opens_at} – {b.closes_at} · {b.timezone}
          </span>
          <a href={"tel:" + b.phone}>
            <Phone size={16} />
            {b.phone}
          </a>
        </div>
        {data.table && (
          <p className="table-banner">Ordering for {data.table.name}</p>
        )}
        {message && (
          <p className="success" role="status">
            {message}
          </p>
        )}
      </div>
      <main>
        <Ordering
          guest
          slug={slug}
          tableToken={table}
          menu={data}
          onSuccess={(order) => router.push("/track/" + order.public_token)}
        />
      </main>
      <footer className="public-footer">
        Powered by RestaurantOS · Please tell our team about any allergies
        before ordering.
      </footer>
      {edit && (
        <Editor
          title={
            edit === "reservation" ? "Reserve a table" : "Share your feedback"
          }
          zone={b.timezone}
          fields={
            edit === "reservation"
              ? [
                  { key: "name" },
                  { key: "phone", type: "tel" },
                  {
                    key: "party_size",
                    type: "number",
                    min: 1,
                    max: 100,
                    default: 2,
                  },
                  {
                    key: "table_id",
                    type: "select",
                    numeric: true,
                    title: "Preferred table",
                    options: data.tables.map((t) => ({
                      value: t.id,
                      label: t.name + " · " + t.capacity + " seats",
                    })),
                  },
                  {
                    key: "starts_at",
                    type: "datetime-local",
                    title: "Reservation time · " + b.timezone,
                  },
                  { key: "notes", type: "textarea", required: false },
                  {
                    key: "notify_consent",
                    type: "boolean",
                    title: "I agree to WhatsApp reservation updates",
                  },
                ]
              : [
                  { key: "name" },
                  {
                    key: "rating",
                    type: "select",
                    numeric: true,
                    options: [1, 2, 3, 4, 5],
                    default: 5,
                  },
                  { key: "message", type: "textarea", title: "Your feedback" },
                ]
          }
          onClose={() => setEdit(null)}
          onSave={async (body) => {
            const r = await api(
              `/public/menu/${slug}/${edit === "reservation" ? "reservations" : "feedback"}`,
              { method: "POST", body },
            );
            setMessage(
              edit === "reservation"
                ? `Reservation #${r.id} confirmed for ${datetime(r.starts_at, b.timezone)}.`
                : "Thank you. Your feedback has been shared with our team.",
            );
          }}
        />
      )}
    </div>
  );
}
