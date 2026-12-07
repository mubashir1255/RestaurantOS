// PostgreSQL schema. Timestamps are UTC "timestamp without time zone" with
// whole-second precision, matching the "YYYY-MM-DD HH:MM:SS" strings the
// application reads and writes.
const TABLES = [
  "plans",
  "tenants",
  "branches",
  "users",
  "user_branches",
  "sessions",
  "password_resets",
  "tables",
  "categories",
  "menu_items",
  "menu_options",
  "ingredients",
  "recipes",
  "customers",
  "delivery_zones",
  "coupons",
  "orders",
  "order_items",
  "cash_shifts",
  "cash_movements",
  "payments",
  "stock_movements",
  "loyalty_ledger",
  "reservations",
  "suppliers",
  "purchase_orders",
  "staff_shifts",
  "attendance",
  "expenses",
  "feedback",
  "outbox",
  "audit_logs",
];
exports.up = async function (k) {
  const nowUtc = k.raw("date_trunc('second', now() at time zone 'utc')");
  const ts = (t, n) => t.timestamp(n, { useTz: false, precision: 0 });
  const base = (t) => {
    t.increments("id");
    ts(t, "created_at").notNullable().defaultTo(nowUtc);
  };
  const tenant = (t) =>
    t.integer("tenant_id").notNullable().references("tenants.id");
  const scope = (t) => {
    tenant(t);
    t.integer("branch_id").notNullable().references("branches.id");
  };
  const fk = (t, name, table, nullable = false) => {
    const c = t.integer(name).references(table + ".id");
    if (!nullable) c.notNullable();
    return c;
  };
  const str = (t, n, len = 120, def) => {
    const c = t.string(n, len).notNullable();
    if (def !== undefined) c.defaultTo(def);
  };
  const flag = (t, n, def = true) => t.boolean(n).notNullable().defaultTo(def);
  const minor = (t, n, def = 0) =>
    t.integer(n).notNullable().defaultTo(def);
  await k.schema.createTable("plans", (t) => {
    t.string("id", 20).primary();
    minor(t, "price_cents");
    minor(t, "branch_limit");
    minor(t, "user_limit");
    t.json("features").notNullable();
  });
  await k.schema.createTable("tenants", (t) => {
    base(t);
    str(t, "name");
    str(t, "slug", 80);
    t.unique("slug");
    str(t, "plan", 20, "pro");
    str(t, "subscription_status", 20, "trial");
    ts(t, "subscription_until");
    minor(t, "custom_price_cents");
    str(t, "currency", 3, "PKR");
    minor(t, "loyalty_earn_per_minor", 10000);
    minor(t, "loyalty_point_value_minor", 100);
    minor(t, "loyalty_expiry_days", 365);
    t.json("loyalty_tiers");
  });
  await k.schema.createTable("branches", (t) => {
    base(t);
    tenant(t);
    str(t, "name");
    str(t, "slug", 80);
    t.unique("slug");
    str(t, "timezone", 80, "Asia/Karachi");
    str(t, "address", 400, "");
    str(t, "phone", 30, "");
    str(t, "opens_at", 5, "09:00");
    str(t, "closes_at", 5, "23:00");
    minor(t, "tax_bps");
    minor(t, "service_bps");
    minor(t, "reservation_minutes", 90);
    minor(t, "reservation_buffer", 15);
    minor(t, "slot_minutes", 30);
    minor(t, "lead_minutes", 15);
    flag(t, "is_active");
    flag(t, "online_ordering");
    flag(t, "table_ordering");
    str(t, "receipt_footer", 400, "Thank you for dining with us.");
  });
  await k.schema.createTable("users", (t) => {
    base(t);
    fk(t, "tenant_id", "tenants", true);
    str(t, "name");
    str(t, "email", 190);
    t.unique("email");
    str(t, "password_hash", 100);
    str(t, "role", 20);
    flag(t, "is_active");
  });
  await k.schema.createTable("user_branches", (t) => {
    fk(t, "user_id", "users");
    fk(t, "branch_id", "branches");
    t.primary(["user_id", "branch_id"]);
  });
  await k.schema.createTable("sessions", (t) => {
    t.uuid("id").primary();
    fk(t, "user_id", "users");
    str(t, "refresh_hash", 64);
    t.unique("refresh_hash");
    ts(t, "expires_at").notNullable();
    flag(t, "revoked", false);
    ts(t, "created_at").defaultTo(nowUtc);
  });
  await k.schema.createTable("password_resets", (t) => {
    base(t);
    fk(t, "user_id", "users");
    str(t, "token_hash", 64);
    t.unique("token_hash");
    ts(t, "expires_at").notNullable();
    flag(t, "used", false);
  });
  await k.schema.createTable("tables", (t) => {
    base(t);
    scope(t);
    str(t, "name", 40);
    str(t, "section", 80, "Main floor");
    minor(t, "capacity", 4);
    str(t, "status", 20, "available");
    str(t, "public_token", 48);
    t.unique("public_token");
    flag(t, "is_active");
    t.unique(["branch_id", "name"]);
  });
  await k.schema.createTable("categories", (t) => {
    base(t);
    scope(t);
    str(t, "name");
    minor(t, "sort_order");
    flag(t, "is_active");
  });
  await k.schema.createTable("menu_items", (t) => {
    base(t);
    scope(t);
    fk(t, "category_id", "categories");
    str(t, "name");
    str(t, "description", 1000, "");
    minor(t, "price_minor");
    str(t, "allergens", 400, "");
    str(t, "dietary", 200, "");
    str(t, "image_url", 300, "");
    str(t, "station", 60, "Kitchen");
    flag(t, "is_active");
    flag(t, "sold_out", false);
    flag(t, "requires_variant", false);
  });
  await k.schema.createTable("menu_options", (t) => {
    base(t);
    scope(t);
    fk(t, "item_id", "menu_items");
    str(t, "name");
    str(t, "kind", 20, "addon");
    minor(t, "price_minor");
    flag(t, "is_active");
  });
  await k.schema.createTable("ingredients", (t) => {
    base(t);
    scope(t);
    str(t, "name");
    str(t, "unit", 8);
    t.decimal("quantity", 16, 3).notNullable().defaultTo(0);
    t.decimal("low_threshold", 16, 3).notNullable().defaultTo(0);
    t.decimal("cost_minor", 16, 4).notNullable().defaultTo(0);
    flag(t, "is_active");
    t.unique(["branch_id", "name"]);
  });
  await k.schema.createTable("recipes", (t) => {
    base(t);
    scope(t);
    fk(t, "item_id", "menu_items");
    fk(t, "ingredient_id", "ingredients");
    t.decimal("quantity", 14, 3).notNullable();
    t.unique(["item_id", "ingredient_id"]);
  });
  await k.schema.createTable("customers", (t) => {
    base(t);
    tenant(t);
    str(t, "name");
    str(t, "phone", 30);
    str(t, "email", 190, "");
    str(t, "preferences", 500, "");
    str(t, "allergies", 500, "");
    str(t, "tags", 300, "");
    flag(t, "marketing_consent", false);
    flag(t, "transactional_consent", false);
    minor(t, "loyalty_debt");
    t.unique(["tenant_id", "phone"]);
  });
  await k.schema.createTable("delivery_zones", (t) => {
    base(t);
    scope(t);
    str(t, "name");
    minor(t, "fee_minor");
    minor(t, "minimum_minor");
    flag(t, "is_active");
  });
  await k.schema.createTable("coupons", (t) => {
    base(t);
    scope(t);
    str(t, "code", 40);
    minor(t, "percent_bps");
    minor(t, "minimum_minor");
    ts(t, "starts_at").notNullable();
    ts(t, "ends_at").notNullable();
    minor(t, "max_uses", 100);
    minor(t, "uses");
    flag(t, "is_active");
    t.unique(["branch_id", "code"]);
  });
  await k.schema.createTable("orders", (t) => {
    base(t);
    scope(t);
    str(t, "public_token", 48);
    t.unique("public_token");
    str(t, "idempotency_key", 80);
    str(t, "request_hash", 64);
    fk(t, "customer_id", "customers", true);
    fk(t, "table_id", "tables", true);
    fk(t, "created_by", "users", true);
    str(t, "channel", 20);
    str(t, "status", 20, "pending");
    str(t, "customer_name", 120, "Guest");
    str(t, "phone", 30, "");
    flag(t, "notify_consent", false);
    str(t, "address", 500, "");
    str(t, "notes", 1000, "");
    ts(t, "scheduled_at");
    for (const n of [
      "subtotal_minor",
      "discount_minor",
      "tax_minor",
      "service_minor",
      "delivery_minor",
      "total_minor",
      "cost_minor",
      "loyalty_redeemed",
      "loyalty_awarded",
    ])
      minor(t, n);
    flag(t, "stock_returned", false);
    str(t, "currency", 3);
    str(t, "cancellation_reason", 500, "");
    ts(t, "completed_at");
    t.unique(["branch_id", "idempotency_key"]);
    t.index(["tenant_id", "branch_id", "created_at"]);
  });
  await k.schema.createTable("order_items", (t) => {
    base(t);
    fk(t, "order_id", "orders");
    fk(t, "item_id", "menu_items");
    str(t, "name");
    str(t, "category_name");
    str(t, "station", 60);
    str(t, "allergens", 400, "");
    t.json("options");
    minor(t, "quantity");
    minor(t, "unit_minor");
    minor(t, "line_minor");
    minor(t, "cost_minor");
  });
  await k.schema.createTable("cash_shifts", (t) => {
    base(t);
    scope(t);
    fk(t, "user_id", "users");
    ts(t, "closed_at");
    minor(t, "opening_minor");
    minor(t, "counted_minor");
    t.bigInteger("expected_minor").defaultTo(0);
    t.bigInteger("variance_minor").defaultTo(0);
  });
  await k.schema.createTable("cash_movements", (t) => {
    base(t);
    scope(t);
    fk(t, "shift_id", "cash_shifts");
    fk(t, "user_id", "users");
    t.integer("amount_minor").notNullable();
    str(t, "reason", 400);
  });
  await k.schema.createTable("payments", (t) => {
    base(t);
    scope(t);
    fk(t, "order_id", "orders");
    fk(t, "shift_id", "cash_shifts", true);
    fk(t, "user_id", "users");
    str(t, "kind", 20);
    str(t, "method", 20);
    minor(t, "amount_minor");
    minor(t, "tendered_minor");
    str(t, "reason", 400, "");
    str(t, "reference", 120, "");
    str(t, "idempotency_key", 80);
    str(t, "request_hash", 64);
    t.unique(["branch_id", "idempotency_key"]);
  });
  await k.schema.createTable("stock_movements", (t) => {
    base(t);
    scope(t);
    fk(t, "ingredient_id", "ingredients");
    fk(t, "order_id", "orders", true);
    fk(t, "user_id", "users", true);
    t.decimal("quantity", 16, 3).notNullable();
    t.decimal("cost_minor", 16, 4).notNullable();
    str(t, "kind", 20);
    str(t, "reason", 400, "");
    str(t, "idempotency_key", 100);
    str(t, "request_hash", 64, "");
    t.unique(["branch_id", "ingredient_id", "idempotency_key"]);
  });
  await k.schema.createTable("loyalty_ledger", (t) => {
    base(t);
    tenant(t);
    fk(t, "customer_id", "customers");
    fk(t, "order_id", "orders", true);
    t.integer("points").notNullable();
    minor(t, "remaining");
    ts(t, "expires_at");
    str(t, "kind", 30);
    str(t, "event_key", 100);
    t.unique("event_key");
  });
  await k.schema.createTable("reservations", (t) => {
    base(t);
    scope(t);
    fk(t, "table_id", "tables", true);
    str(t, "name");
    str(t, "phone", 30);
    minor(t, "party_size");
    ts(t, "starts_at").notNullable();
    ts(t, "ends_at").notNullable();
    str(t, "status", 20, "confirmed");
    str(t, "notes", 500, "");
    str(t, "public_token", 48);
    flag(t, "notify_consent", false);
    t.index(["branch_id", "starts_at"]);
  });
  await k.schema.createTable("suppliers", (t) => {
    base(t);
    scope(t);
    str(t, "name");
    str(t, "phone", 30, "");
    str(t, "email", 190, "");
    str(t, "notes", 500, "");
    flag(t, "is_active");
  });
  await k.schema.createTable("purchase_orders", (t) => {
    base(t);
    scope(t);
    fk(t, "supplier_id", "suppliers");
    str(t, "status", 20, "ordered");
    t.json("lines").notNullable();
    minor(t, "total_minor");
    str(t, "notes", 500, "");
    ts(t, "received_at");
  });
  await k.schema.createTable("staff_shifts", (t) => {
    base(t);
    scope(t);
    fk(t, "user_id", "users");
    ts(t, "starts_at").notNullable();
    ts(t, "ends_at").notNullable();
    str(t, "notes", 500, "");
  });
  await k.schema.createTable("attendance", (t) => {
    base(t);
    scope(t);
    fk(t, "user_id", "users");
    ts(t, "clock_in").notNullable();
    ts(t, "clock_out");
    ts(t, "break_started");
    minor(t, "break_seconds");
    str(t, "correction_reason", 400, "");
  });
  await k.schema.createTable("expenses", (t) => {
    base(t);
    scope(t);
    str(t, "category", 80);
    str(t, "description", 400);
    minor(t, "amount_minor");
    t.date("expense_date").notNullable();
  });
  await k.schema.createTable("feedback", (t) => {
    base(t);
    scope(t);
    str(t, "name");
    minor(t, "rating");
    str(t, "message", 1000);
    str(t, "status", 20, "open");
    str(t, "response", 1000, "");
  });
  await k.schema.createTable("outbox", (t) => {
    base(t);
    fk(t, "tenant_id", "tenants", true);
    fk(t, "branch_id", "branches", true);
    str(t, "channel", 20);
    str(t, "recipient", 190);
    t.json("payload").notNullable();
    str(t, "event_key", 150);
    t.unique("event_key");
    str(t, "status", 30, "pending");
    minor(t, "attempts");
    ts(t, "next_attempt_at");
    ts(t, "locked_until");
    str(t, "provider_id", 150, "");
    str(t, "last_error", 400, "");
  });
  await k.schema.createTable("audit_logs", (t) => {
    base(t);
    fk(t, "tenant_id", "tenants", true);
    fk(t, "branch_id", "branches", true);
    fk(t, "user_id", "users", true);
    str(t, "action", 80);
    str(t, "entity", 80);
    str(t, "entity_id", 80);
    t.json("details");
    t.index(["tenant_id", "created_at"]);
  });
  // The app connects with its own database role. Row Level Security with no
  // policies keeps every table closed to Supabase's public Data API roles.
  for (const table of [...TABLES, "knex_migrations", "knex_migrations_lock"])
    await k.raw("ALTER TABLE ?? ENABLE ROW LEVEL SECURITY", [table]);
};
exports.down = async (k) => {
  for (const table of [...TABLES].reverse())
    await k.schema.dropTableIfExists(table);
};
