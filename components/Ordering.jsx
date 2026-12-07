import { useState } from "react";
import { Plus, Minus, ShoppingBag, X } from "lucide-react";
import { api, key, money } from "../lib/client";
import { Heading, Field, ErrorBox, Modal, SearchBox, Empty } from "./ui";
export default function Ordering({
  ctx,
  menu,
  guest = false,
  slug,
  tableToken,
  onSuccess,
}) {
  const [cart, setCart] = useState([]),
    [category, setCategory] = useState("all"),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState(null),
    [options, setOptions] = useState([]),
    [form, setForm] = useState({
      channel: tableToken ? "dine_in" : "takeaway",
      customer_name: "",
      phone: "",
      address: "",
      notes: "",
      table_id: "",
      delivery_zone_id: "",
      customer_id: "",
      coupon_code: "",
      loyalty_points: 0,
      discount_minor: 0,
      discount_reason: "",
      scheduled_at: "",
      notify_consent: false,
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    [requestKey, setRequestKey] = useState(null);
  const currency = guest ? menu.currency : ctx.tenant.currency,
    branch = guest ? menu.branch : ctx.branch;
  const items = menu.items || menu.menu_items || [],
    availableOptions = menu.options || menu.menu_options || [],
    categories = menu.categories || [],
    customers = menu.customers || [];
  const subtotal = cart.reduce((s, l) => s + l.price * l.quantity, 0),
    count = cart.reduce((s, l) => s + l.quantity, 0);
  function fresh() {
    setRequestKey(null);
  }
  function change(k, v) {
    fresh();
    setForm((s) => ({ ...s, [k]: v }));
  }
  function add(item, optionIds = []) {
    const opts = availableOptions.filter((o) => optionIds.includes(o.id)),
      signature = item.id + ":" + optionIds.slice().sort().join(",");
    fresh();
    setCart((c) => {
      const found = c.find((l) => l.signature === signature);
      return found
        ? c.map((l) =>
            l.signature === signature
              ? { ...l, quantity: Math.min(99, l.quantity + 1) }
              : l,
          )
        : [
            ...c,
            {
              signature,
              item,
              optionIds,
              options: opts,
              quantity: 1,
              price:
                item.price_minor + opts.reduce((s, o) => s + o.price_minor, 0),
            },
          ];
    });
    setSelected(null);
    setOptions([]);
  }
  function quantity(signature, delta) {
    fresh();
    setCart((c) =>
      c
        .map((l) =>
          l.signature === signature
            ? { ...l, quantity: Math.min(99, l.quantity + delta) }
            : l,
        )
        .filter((l) => l.quantity > 0),
    );
  }
  async function submit(hold = false) {
    setBusy(true);
    setError(null);
    const id = requestKey || key();
    setRequestKey(id);
    const body = {
      ...form,
      idempotency_key: id,
      items: cart.map((l) => ({
        item_id: l.item.id,
        quantity: l.quantity,
        option_ids: l.optionIds,
      })),
      table_token: tableToken || undefined,
      hold,
    };
    for (const k of ["customer_id", "table_id", "delivery_zone_id"])
      if (!body[k]) delete body[k];
    try {
      const result = await api(
        guest ? `/public/menu/${slug}/orders` : "/orders",
        { method: "POST", branch: ctx?.branch.id, body },
      );
      setCart([]);
      setRequestKey(null);
      onSuccess(result);
    } catch (e) {
      setError(e);
      if (e.status >= 400 && e.status < 500) setRequestKey(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="ordering">
        <section className="catalog">
          <div className="catalog-tools">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Find a dish or drink…"
            />
            <div className="chips">
              <button
                className={category === "all" ? "selected" : ""}
                onClick={() => setCategory("all")}
              >
                All items
              </button>
              {categories
                .filter((c) => c.is_active !== 0)
                .map((c) => (
                  <button
                    key={c.id}
                    className={category === c.id ? "selected" : ""}
                    onClick={() => setCategory(c.id)}
                  >
                    {c.name}
                  </button>
                ))}
            </div>
          </div>
          <div className="menu-grid">
            {items
              .filter(
                (i) =>
                  i.is_active !== 0 &&
                  (category === "all" || i.category_id === category) &&
                  i.name.toLowerCase().includes(search.toLowerCase()),
              )
              .map((item) => (
                <article className="menu-card" key={item.id}>
                  {item.image_url && (
                    <img src={item.image_url} alt={item.name} />
                  )}
                  <div>
                    <span className="menu-category">
                      {categories.find((c) => c.id === item.category_id)?.name}
                    </span>
                    <h3>{item.name}</h3>
                    <p>{item.description}</p>
                    {item.allergens && (
                      <small className="allergen">
                        Contains: {item.allergens}
                      </small>
                    )}
                    {item.dietary && <small>{item.dietary}</small>}
                    <div className="menu-card-bottom">
                      <strong>{money(item.price_minor, currency)}</strong>
                      <button
                        aria-label={"Add " + item.name}
                        disabled={
                          Boolean(item.sold_out) ||
                          busy ||
                          (guest && !branch.online_ordering)
                        }
                        onClick={() => {
                          if (
                            availableOptions.some(
                              (o) => o.item_id === item.id && o.is_active !== 0,
                            )
                          ) {
                            setSelected(item);
                            setOptions([]);
                          } else add(item);
                        }}
                      >
                        {item.sold_out ? "Sold out" : <Plus size={19} />}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
          </div>
          {!items.length && (
            <Empty>The menu is being prepared. Please check again soon.</Empty>
          )}
        </section>
        <aside className="cart card">
          <div className="card-head">
            <h2>{guest ? "Your order" : "Current order"}</h2>
            <span className="count">{count}</span>
          </div>
          <ErrorBox error={error} />
          {guest && !branch.online_ordering && (
            <p className="notice">Online ordering is currently paused.</p>
          )}
          <div className="cart-items">
            {!cart.length ? (
              <Empty>
                <ShoppingBag size={30} />
                Add something from the menu.
              </Empty>
            ) : (
              cart.map((l) => (
                <div className="cart-line" key={l.signature}>
                  <div>
                    <strong>{l.item.name}</strong>
                    {l.options.length > 0 && (
                      <small>{l.options.map((o) => o.name).join(", ")}</small>
                    )}
                    <span>{money(l.price * l.quantity, currency)}</span>
                  </div>
                  <div className="quantity">
                    <button
                      className="icon"
                      aria-label={"Remove one " + l.item.name}
                      disabled={busy}
                      onClick={() => quantity(l.signature, -1)}
                    >
                      <Minus size={14} />
                    </button>
                    <span>{l.quantity}</span>
                    <button
                      className="icon"
                      aria-label={"Add one " + l.item.name}
                      disabled={busy}
                      onClick={() => quantity(l.signature, 1)}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="cart-form">
            <Field label="Order type">
              <select
                value={form.channel}
                disabled={busy}
                onChange={(e) => change("channel", e.target.value)}
              >
                {(!guest || tableToken) && (
                  <option value="dine_in">
                    Dine in{guest && menu.table ? " · " + menu.table.name : ""}
                  </option>
                )}
                <option value="takeaway">Takeaway</option>
                <option value="delivery">Delivery</option>
              </select>
            </Field>
            {form.channel === "dine_in" && !guest && (
              <Field label="Table">
                <select
                  value={form.table_id}
                  onChange={(e) => change("table_id", e.target.value)}
                >
                  <option value="">Choose a table</option>
                  {(menu.tables || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.status}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!guest && (
              <Field label="Customer account">
                <select
                  value={form.customer_id}
                  onChange={(e) => {
                    const c = customers.find(
                      (c) => c.id === Number(e.target.value),
                    );
                    fresh();
                    setForm((s) => ({
                      ...s,
                      customer_id: e.target.value,
                      customer_name: c?.name || "",
                      phone: c?.phone || "",
                      loyalty_points: 0,
                    }));
                  }}
                >
                  <option value="">Guest / no account</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {form.customer_id &&
              customers.find((c) => c.id === Number(form.customer_id))
                ?.allergies && (
                <p className="error">
                  Customer allergies:{" "}
                  {
                    customers.find((c) => c.id === Number(form.customer_id))
                      .allergies
                  }
                </p>
              )}
            <div className="form-grid">
              <Field label="Guest name">
                <input
                  value={form.customer_name}
                  maxLength={120}
                  onChange={(e) => change("customer_name", e.target.value)}
                />
              </Field>
              <Field label="Contact phone">
                <input
                  type="tel"
                  value={form.phone}
                  maxLength={30}
                  onChange={(e) => change("phone", e.target.value)}
                />
              </Field>
            </div>
            {form.channel === "delivery" && (
              <>
                <Field label="Delivery zone">
                  <select
                    value={form.delivery_zone_id}
                    onChange={(e) => change("delivery_zone_id", e.target.value)}
                  >
                    <option value="">Choose a zone</option>
                    {(menu.delivery_zones || []).map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} · {money(z.fee_minor, currency)} fee · min.{" "}
                        {money(z.minimum_minor, currency)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Delivery address">
                  <textarea
                    value={form.address}
                    maxLength={500}
                    onChange={(e) => change("address", e.target.value)}
                  />
                </Field>
              </>
            )}
            <details>
              <summary>Notes, schedule & discounts</summary>
              <Field label="Kitchen notes">
                <textarea
                  value={form.notes}
                  maxLength={1000}
                  onChange={(e) => change("notes", e.target.value)}
                />
              </Field>
              <Field
                label={"Scheduled time · " + branch.timezone}
                hint={`Optional. Use a ${branch.slot_minutes}-minute slot during opening hours.`}
              >
                <input
                  type="datetime-local"
                  value={form.scheduled_at}
                  onChange={(e) => change("scheduled_at", e.target.value)}
                />
              </Field>
              <Field label="Coupon code">
                <input
                  value={form.coupon_code}
                  maxLength={40}
                  onChange={(e) => change("coupon_code", e.target.value)}
                />
              </Field>
              {!guest &&
                ctx.plan.features.includes("loyalty") &&
                form.customer_id && (
                  <Field label="Loyalty points to redeem">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.loyalty_points}
                      onChange={(e) =>
                        change("loyalty_points", Number(e.target.value))
                      }
                    />
                  </Field>
                )}
              {!guest &&
                ["owner", "manager", "cashier"].includes(ctx.user.role) && (
                  <>
                    <Field label="Manual discount">
                      <input
                        type="number"
                        step=".01"
                        min="0"
                        value={form.discount_minor / 100}
                        onChange={(e) =>
                          change(
                            "discount_minor",
                            Math.round(Number(e.target.value) * 100),
                          )
                        }
                      />
                    </Field>
                    <Field label="Discount reason">
                      <input
                        value={form.discount_reason}
                        onChange={(e) =>
                          change("discount_reason", e.target.value)
                        }
                      />
                    </Field>
                  </>
                )}
            </details>
            <label className="check-line">
              <input
                type="checkbox"
                checked={form.notify_consent}
                onChange={(e) => change("notify_consent", e.target.checked)}
              />
              I agree to receive WhatsApp updates for this order.
            </label>
            <div className="cart-total">
              <span>Item subtotal</span>
              <strong>{money(subtotal, currency)}</strong>
            </div>
            <p className="muted small">
              Tax {branch.tax_bps / 100}% · Service {branch.service_bps / 100}%.
              Final discounts, fees and total are confirmed when you place the
              order. Payment is collected by restaurant staff.
            </p>
            <button
              className="full"
              disabled={
                !cart.length || busy || (guest && !branch.online_ordering)
              }
              onClick={() => submit(false)}
            >
              {busy
                ? "Placing order…"
                : guest
                  ? "Place order"
                  : "Send to kitchen"}
            </button>
            {!guest && (
              <button
                className="secondary full"
                disabled={!cart.length || busy}
                onClick={() => submit(true)}
              >
                Hold bill
              </button>
            )}
          </div>
        </aside>
      </div>
      {selected && (
        <Modal title={selected.name} onClose={() => setSelected(null)}>
          <p>
            {selected.requires_variant
              ? "Choose one size, then any extras."
              : "Choose your extras."}
          </p>
          {availableOptions
            .filter((o) => o.item_id === selected.id && o.is_active !== 0)
            .map((o) => (
              <label className="option-line" key={o.id}>
                <input
                  type={o.kind === "variant" ? "radio" : "checkbox"}
                  name={o.kind === "variant" ? "variant" : undefined}
                  checked={options.includes(o.id)}
                  onChange={(e) =>
                    setOptions((ids) =>
                      o.kind === "variant"
                        ? [
                            ...ids.filter(
                              (id) =>
                                availableOptions.find((x) => x.id === id)
                                  ?.kind !== "variant",
                            ),
                            o.id,
                          ]
                        : e.target.checked
                          ? [...ids, o.id]
                          : ids.filter((id) => id !== o.id),
                    )
                  }
                />
                <span>{o.name}</span>
                <strong>+ {money(o.price_minor, currency)}</strong>
              </label>
            ))}
          <div className="form-footer">
            <button
              disabled={
                selected.requires_variant &&
                !options.some(
                  (id) =>
                    availableOptions.find((o) => o.id === id)?.kind ===
                    "variant",
                )
              }
              onClick={() => add(selected, options)}
            >
              Add to order
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
