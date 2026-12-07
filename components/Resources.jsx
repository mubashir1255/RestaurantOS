import { useState } from "react";
import { Plus, Download, Pencil, Trash2, History } from "lucide-react";
import { api, money, label, datetime } from "../lib/client";
import {
  useData,
  Loading,
  ErrorBox,
  Editor,
  Heading,
  DataTable,
  Pager,
  SearchBox,
  Badge,
  Modal,
} from "./ui";
const f = (key, type = "text", extra = {}) => ({ key, type, ...extra });
const active = f("is_active", "boolean", { title: "Available", default: true });
export function resourceFields(resource, lookups = {}) {
  const pick = (key, collection, title) =>
    f(key, "select", {
      title,
      numeric: true,
      options: (lookups[collection] || []).map((x) => ({
        value: x.id,
        label: x.name,
      })),
    });
  const fields = {
    categories: [
      f("name"),
      f("sort_order", "number", { default: 0, min: 0 }),
      active,
    ],
    menu_items: [
      f("name"),
      pick("category_id", "categories", "Category"),
      f("description", "textarea", { required: false }),
      f("price_minor", "money", { title: "Price" }),
      f("station", "text", { default: "Kitchen" }),
      f("allergens", "text", { required: false }),
      f("dietary", "text", { required: false, title: "Dietary labels" }),
      f("image_url", "image", { title: "Menu photo", required: false }),
      active,
      f("sold_out", "boolean"),
      f("requires_variant", "boolean", { title: "Require one size / variant" }),
    ],
    menu_options: [
      pick("item_id", "menu_items", "Menu item"),
      f("name"),
      f("kind", "select", { options: ["addon", "variant"] }),
      f("price_minor", "money", { title: "Additional price" }),
      active,
    ],
    tables: [
      f("name"),
      f("section", "text", { default: "Main floor" }),
      f("capacity", "number", { default: 4, min: 1 }),
      f("status", "select", {
        options: ["available", "occupied", "cleaning"],
        default: "available",
      }),
      active,
    ],
    ingredients: [
      f("name"),
      f("unit", "select", { options: ["g", "kg", "ml", "l", "pcs"] }),
      f("low_threshold", "number", {
        min: 0,
        step: ".001",
        default: 0,
        title: "Low stock alert at",
      }),
      active,
    ],
    recipes: [
      pick("item_id", "menu_items", "Menu item"),
      pick("ingredient_id", "ingredients", "Ingredient"),
      f("quantity", "number", {
        min: 0.001,
        step: ".001",
        hint: "Quantity per menu item, in the ingredient’s stock unit.",
      }),
    ],
    suppliers: [
      f("name"),
      f("phone", "text", { required: false }),
      f("email", "email", { required: false }),
      f("notes", "textarea", { required: false }),
      active,
    ],
    delivery_zones: [
      f("name"),
      f("fee_minor", "money", { title: "Delivery fee" }),
      f("minimum_minor", "money", { title: "Minimum order", default: 0 }),
      active,
    ],
    coupons: [
      f("code"),
      f("percent_bps", "number", {
        title: "Discount (basis points)",
        hint: "100 basis points = 1%.",
        min: 1,
        max: 10000,
      }),
      f("minimum_minor", "money", { title: "Minimum spend" }),
      f("starts_at", "datetime-local"),
      f("ends_at", "datetime-local"),
      f("max_uses", "number", { default: 100, min: 1 }),
      active,
    ],
    expenses: [
      f("category"),
      f("description"),
      f("amount_minor", "money", { title: "Amount" }),
      f("expense_date", "date", {
        default: new Date().toISOString().slice(0, 10),
      }),
    ],
    customers: [
      f("name"),
      f("phone"),
      f("email", "email", { required: false }),
      f("preferences", "textarea", { required: false }),
      f("allergies", "text", { required: false }),
      f("tags", "text", { required: false }),
      f("marketing_consent", "boolean", {
        title: "Consent to marketing messages",
      }),
      f("transactional_consent", "boolean", {
        title: "Consent to order notifications",
      }),
    ],
    feedback: [
      f("name"),
      f("rating", "number", { min: 1, max: 5 }),
      f("message", "textarea"),
      f("status", "select", { default: "open", options: ["open", "resolved"] }),
      f("response", "textarea", {
        required: false,
        title: "Internal response / resolution note",
      }),
    ],
  };
  return fields[resource] || [];
}
export default function Resources({
  ctx,
  resource,
  title,
  subtitle,
  compact = false,
}) {
  const [refresh, bump] = useState(0),
    [page, setPage] = useState(1),
    [query, setQuery] = useState(""),
    [edit, setEdit] = useState(null),
    [history, setHistory] = useState(null),
    [error, setError] = useState(null);
  const branch = ctx.branch.id;
  const { data, error: loadError } = useData(
    `/resources/${resource}?page=${page}&q=${encodeURIComponent(query)}`,
    branch,
    refresh,
  );
  const { data: lookups } = useData("/lookups", branch, refresh);
  const fields = resourceFields(resource, lookups || {});
  const resolve = (collection, id) =>
    lookups?.[collection]?.find((x) => x.id === id)?.name || id;
  const columns = fields
    .filter(
      (f) =>
        !["textarea", "image"].includes(f.type) &&
        ![
          "preferences",
          "allergies",
          "tags",
          "marketing_consent",
          "transactional_consent",
          "dietary",
          "requires_variant",
          "sort_order",
        ].includes(f.key),
    )
    .slice(0, 6)
    .map((f) => ({
      key: f.key,
      title: f.title || label(f.key),
      render: (r) =>
        f.type === "money" ? (
          money(r[f.key], ctx.tenant.currency)
        ) : f.type === "boolean" ? (
          <Badge>{r[f.key] ? "active" : "inactive"}</Badge>
        ) : f.key === "category_id" ? (
          resolve("categories", r.category_id)
        ) : f.key === "item_id" ? (
          resolve("menu_items", r.item_id)
        ) : f.key === "ingredient_id" ? (
          resolve("ingredients", r.ingredient_id)
        ) : f.type === "datetime-local" ? (
          datetime(r[f.key], ctx.branch.timezone)
        ) : (
          r[f.key]
        ),
    }));
  if (resource === "ingredients") columns.unshift({ key: "id", title: "ID" });
  if (resource === "ingredients")
    columns.splice(
      2,
      0,
      {
        key: "quantity",
        title: "In stock",
        render: (r) => (
          <span
            className={
              Number(r.quantity) <= Number(r.low_threshold) ? "danger-text" : ""
            }
          >
            {Number(r.quantity)} {r.unit}
          </span>
        ),
      },
      {
        key: "cost_minor",
        title: "Avg. unit cost",
        render: (r) => money(r.cost_minor, ctx.tenant.currency),
      },
    );
  return (
    <section className={compact ? "section-gap" : ""}>
      <Heading title={title || label(resource)} subtitle={subtitle}>
        <button onClick={() => setEdit({})}>
          <Plus size={17} />
          Add{" "}
          {resource === "menu_items"
            ? "item"
            : resource === "customers"
              ? "customer"
              : "record"}
        </button>
        {resource === "customers" && (
          <a
            className="button secondary"
            href={`/api/v1/customers.csv?branch_id=${branch}`}
          >
            <Download size={16} />
            Export
          </a>
        )}
      </Heading>
      <div className="card">
        <div className="toolbar">
          <SearchBox
            value={query}
            onChange={(v) => {
              setQuery(v);
              setPage(1);
            }}
          />
        </div>
        <ErrorBox error={error || loadError} />
        {!data && !loadError ? (
          <Loading />
        ) : (
          <DataTable
            rows={data?.rows}
            columns={columns}
            actions={(row) => (
              <>
                <button
                  className="icon"
                  aria-label={"Edit " + (row.name || row.id)}
                  onClick={() => setEdit(row)}
                >
                  <Pencil size={16} />
                </button>
                {resource === "tables" && (
                  <a
                    className="text-button"
                    target="_blank"
                    rel="noreferrer"
                    href={`/api/v1/qr/${row.id}?branch_id=${branch}`}
                  >
                    QR code
                  </a>
                )}
                {resource === "customers" && (
                  <button
                    className="text-button"
                    onClick={() => setHistory(row.id)}
                  >
                    History
                  </button>
                )}
                {resource === "recipes" && (
                  <button
                    className="icon"
                    aria-label="Delete recipe"
                    onClick={async () => {
                      if (
                        !confirm(
                          "Remove this ingredient from the recipe? Existing order costs will remain recorded.",
                        )
                      )
                        return;
                      try {
                        await api("/resources/recipes/" + row.id, {
                          method: "DELETE",
                          branch,
                        });
                        bump((v) => v + 1);
                      } catch (e) {
                        setError(e);
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </>
            )}
          />
        )}
        <Pager data={data} onPage={setPage} />
      </div>
      {edit && (
        <Editor
          title={
            (edit.id ? "Edit " : "Add ") +
            (resource === "menu_items" ? "menu item" : label(resource))
          }
          fields={fields.map((f) =>
            resource === "ingredients" && edit.id && f.key === "unit"
              ? { ...f, type: "text", readOnly: true }
              : f,
          )}
          initial={edit}
          branch={branch}
          zone={ctx.branch.timezone}
          onClose={() => setEdit(null)}
          onSave={async (body) => {
            await api(
              "/resources/" + resource + (edit.id ? "/" + edit.id : ""),
              { method: edit.id ? "PATCH" : "POST", body, branch },
            );
            bump((x) => x + 1);
          }}
        />
      )}
      {history && (
        <CustomerHistory
          ctx={ctx}
          id={history}
          onClose={() => setHistory(null)}
        />
      )}
    </section>
  );
}
function CustomerHistory({ ctx, id, onClose }) {
  const { data, error } = useData(
    "/customers/" + id + "/history",
    ctx.branch.id,
  );
  return (
    <Modal title="Customer history" onClose={onClose} wide>
      <ErrorBox error={error} />
      {data ? (
        <>
          <h3>{data.customer.name}</h3>
          <div className="summary-strip">
            <span>{data.points} available points</span>
            <Badge>{data.tier}</Badge>
            <span>Reward debt: {data.customer.loyalty_debt} points</span>
          </div>
          {data.customer.allergies && (
            <p className="error">Allergies: {data.customer.allergies}</p>
          )}
          <h3>Orders</h3>
          <DataTable
            rows={data.orders}
            columns={[
              { key: "id", title: "Order" },
              { key: "status", render: (r) => <Badge>{r.status}</Badge> },
              {
                key: "created_at",
                render: (r) => datetime(r.created_at, ctx.branch.timezone),
              },
              {
                key: "total_minor",
                title: "Total",
                render: (r) => money(r.total_minor, r.currency),
              },
            ]}
          />
          <h3>Loyalty ledger</h3>
          <DataTable
            rows={data.ledger}
            columns={[
              { key: "kind" },
              { key: "points" },
              { key: "remaining" },
              {
                key: "expires_at",
                render: (r) => datetime(r.expires_at, ctx.branch.timezone),
              },
            ]}
          />
        </>
      ) : (
        <Loading />
      )}
    </Modal>
  );
}
export function Tabs({ items, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(([key, title]) => (
        <button
          key={key}
          role="tab"
          aria-selected={value === key}
          className={value === key ? "selected" : ""}
          onClick={() => onChange(key)}
        >
          {title}
        </button>
      ))}
    </div>
  );
}
