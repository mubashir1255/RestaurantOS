const db = require("./db");
const {
  assert,
  token,
  fingerprint,
  json,
  utc,
  sqlDate,
  integer,
  ratio,
  quantity,
  lockBranch,
  audit,
  localTime,
  inHours,
  DateTime,
  Decimal,
} = require("./lib");
const { subscription } = require("./auth");
const finalStates = ["served", "picked_up", "delivered"];
const activeStates = ["held", "pending", "accepted", "preparing", "ready"];
const transitions = {
  held: ["pending", "cancelled"],
  pending: ["accepted", "rejected", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served", "picked_up", "delivered", "cancelled"],
};
const scoped = (ctx) => ({
  tenant_id: ctx.tenant.id,
  branch_id: ctx.branch.id,
});
async function queue(trx, ctx, event, recipient, text) {
  if (!recipient) return;
  const plan = await trx("plans").where({ id: ctx.tenant.plan }).first();
  if (!json(plan?.features).includes("whatsapp")) return;
  await trx("outbox")
    .insert({
      ...scoped(ctx),
      event_key: event,
      channel: "whatsapp",
      recipient,
      payload: JSON.stringify({ text }),
    })
    .onConflict("event_key")
    .ignore();
}
async function totals(trx, orderId) {
  const p = await trx("payments").where({ order_id: orderId });
  return p.reduce(
    (sum, x) => sum + (x.kind === "refund" ? -1 : 1) * x.amount_minor,
    0,
  );
}
async function detail(ctx, id, trx = db) {
  const order = await trx("orders")
    .where({ ...scoped(ctx), id })
    .first();
  assert(order, "Order not found.", 404);
  return {
    ...order,
    paid_minor: await totals(trx, id),
    items: (await trx("order_items").where({ order_id: id })).map((x) => ({
      ...x,
      options: json(x.options),
    })),
    payments: await trx("payments")
      .where({ ...scoped(ctx), order_id: id })
      .orderBy("id"),
  };
}
async function availablePoints(t, customerId) {
  const lots = await t("loyalty_ledger")
    .where({ customer_id: customerId })
    .where("remaining", ">", 0)
    .where("expires_at", ">", utc());
  return lots.reduce((n, l) => n + l.remaining, 0);
}
async function consumePoints(t, customerId, points) {
  let left = points;
  const lots = await t("loyalty_ledger")
    .where({ customer_id: customerId })
    .where("remaining", ">", 0)
    .where("expires_at", ">", utc())
    .orderBy("expires_at")
    .orderBy("id")
    .forUpdate();
  for (const lot of lots) {
    const take = Math.min(left, lot.remaining);
    if (take)
      await t("loyalty_ledger")
        .where({ id: lot.id })
        .decrement("remaining", take);
    left -= take;
    if (!left) break;
  }
  return left;
}
async function creditPoints(t, ctx, order, points, event, kind) {
  if (
    !points ||
    (await t("loyalty_ledger").where({ event_key: event }).first())
  )
    return;
  const customer = await t("customers")
    .where({ id: order.customer_id })
    .forUpdate()
    .first();
  const debtPayment = Math.min(points, customer.loyalty_debt);
  await t("customers")
    .where({ id: customer.id })
    .decrement("loyalty_debt", debtPayment);
  await t("loyalty_ledger").insert({
    tenant_id: ctx.tenant.id,
    customer_id: customer.id,
    order_id: order.id,
    points,
    remaining: points - debtPayment,
    expires_at: sqlDate(
      DateTime.utc().plus({ days: ctx.tenant.loyalty_expiry_days }),
    ),
    kind,
    event_key: event,
  });
}
async function reconcileLoyalty(t, ctx, order) {
  if (!order.customer_id) return;
  await t("customers").where({ id: order.customer_id }).forUpdate().first();
  const paid = await totals(t, order.id);
  if (
    finalStates.includes(order.status) &&
    paid >= order.total_minor &&
    !order.loyalty_awarded &&
    json(
      (await t("plans").where({ id: ctx.tenant.plan }).first()).features,
    ).includes("loyalty")
  ) {
    const points = Math.floor(
      order.total_minor / ctx.tenant.loyalty_earn_per_minor,
    );
    await creditPoints(t, ctx, order, points, `earn:${order.id}`, "earn");
    await t("orders")
      .where({ id: order.id })
      .update({ loyalty_awarded: points });
    order.loyalty_awarded = points;
  }
  if (order.loyalty_awarded) {
    const target = order.total_minor
      ? Math.ceil(
          order.loyalty_awarded * (1 - Math.max(0, paid) / order.total_minor),
        )
      : 0;
    const prior = await t("loyalty_ledger")
      .where({ order_id: order.id, kind: "refund_reversal" })
      .sum({ n: "points" })
      .first();
    const reverse = target - Math.abs(Number(prior.n || 0));
    if (reverse > 0) {
      const debt = await consumePoints(t, order.customer_id, reverse);
      if (debt)
        await t("customers")
          .where({ id: order.customer_id })
          .increment("loyalty_debt", debt);
      await t("loyalty_ledger").insert({
        tenant_id: ctx.tenant.id,
        customer_id: order.customer_id,
        order_id: order.id,
        points: -reverse,
        kind: "refund_reversal",
        event_key: `reverse:${order.id}:${target}`,
      });
    }
  }
  if (
    order.loyalty_redeemed &&
    paid === 0 &&
    (finalStates.includes(order.status) ||
      ["cancelled", "rejected"].includes(order.status))
  )
    await creditPoints(
      t,
      ctx,
      order,
      order.loyalty_redeemed,
      `restore:${order.id}`,
      "redemption_restored",
    );
}
async function createOrder(ctx, body, isPublic = false) {
  return db.transaction(async (t) => {
    const branch = await lockBranch(t, ctx);
    subscription(ctx.tenant);
    const idem = String(body.idempotency_key || "");
    assert(/^[\w-]{8,80}$/.test(idem), "An idempotency key is required.");
    const digest = fingerprint(body);
    const previous = await t("orders")
      .where({ ...scoped(ctx), idempotency_key: idem })
      .first();
    if (previous) {
      assert(
        previous.request_hash === digest,
        "That request key was already used for a different order.",
        409,
      );
      return detail(ctx, previous.id, t);
    }
    const channel = body.channel || "takeaway";
    assert(
      ["dine_in", "takeaway", "delivery"].includes(channel),
      "Choose a valid order type.",
    );
    if (isPublic) {
      assert(branch.online_ordering, "Online ordering is paused.", 409);
      assert(
        inHours(DateTime.now().setZone(branch.timezone), branch) ||
          body.scheduled_at,
        "The restaurant is closed. Choose a future time.",
        409,
      );
    }
    assert(
      Array.isArray(body.items) &&
        body.items.length > 0 &&
        body.items.length <= 60,
      "Add between 1 and 60 items.",
    );
    let subtotal = 0,
      totalCost = 0;
    const lines = [],
      required = new Map();
    for (const requested of body.items) {
      const item = await t("menu_items")
        .where({
          ...scoped(ctx),
          id: integer(requested.item_id, 1),
          is_active: true,
          sold_out: false,
        })
        .first();
      assert(item, "An item is unavailable.", 409);
      const category = await t("categories")
        .where({ id: item.category_id, is_active: true })
        .first();
      assert(category, "An item category is unavailable.", 409);
      const qty = integer(requested.quantity, 1, 99);
      const ids = requested.option_ids || [];
      assert(
        Array.isArray(ids) &&
          ids.length <= 20 &&
          new Set(ids.map(Number)).size === ids.length,
        "Invalid options.",
      );
      const opts = ids.length
        ? await t("menu_options")
            .where({ ...scoped(ctx), item_id: item.id, is_active: true })
            .whereIn(
              "id",
              ids.map((x) => integer(x, 1)),
            )
        : [];
      assert(opts.length === ids.length, "An option is unavailable.", 409);
      const variants = opts.filter((x) => x.kind === "variant").length;
      assert(
        variants <= 1 && (!item.requires_variant || variants === 1),
        "Choose one size or variant.",
      );
      const unit =
        item.price_minor + opts.reduce((s, o) => s + o.price_minor, 0);
      const line = unit * qty;
      subtotal += line;
      const recipes = await t("recipes").where({
        ...scoped(ctx),
        item_id: item.id,
      });
      let cost = new Decimal(0);
      for (const r of recipes) {
        const ingredient = await t("ingredients")
          .where({ ...scoped(ctx), id: r.ingredient_id, is_active: true })
          .first();
        assert(ingredient, "Recipe ingredient is unavailable.", 409);
        const need = quantity(r.quantity).mul(qty);
        required.set(
          ingredient.id,
          (required.get(ingredient.id) || new Decimal(0)).plus(need),
        );
        cost = cost.plus(need.mul(ingredient.cost_minor));
      }
      const lineCost = cost.toDecimalPlaces(0).toNumber();
      totalCost += lineCost;
      lines.push({
        item_id: item.id,
        name: item.name,
        category_name: category.name,
        station: item.station,
        allergens: item.allergens,
        options: JSON.stringify(
          opts.map((o) => ({
            id: o.id,
            name: o.name,
            price_minor: o.price_minor,
          })),
        ),
        quantity: qty,
        unit_minor: unit,
        line_minor: line,
        cost_minor: lineCost,
      });
    }
    integer(subtotal);
    integer(totalCost);
    let table = null;
    if (channel === "dine_in") {
      const query = t("tables").where({ ...scoped(ctx), is_active: true });
      table = isPublic
        ? await query
            .where({ public_token: String(body.table_token || "") })
            .first()
        : await query.where({ id: integer(body.table_id, 1) }).first();
      assert(
        table && table.status !== "cleaning",
        "Choose an available dining table.",
      );
      if (isPublic)
        assert(branch.table_ordering, "Table ordering is paused.", 409);
    }
    let customer = null;
    if (!isPublic && body.customer_id) {
      customer = await t("customers")
        .where({ tenant_id: ctx.tenant.id, id: integer(body.customer_id, 1) })
        .forUpdate()
        .first();
      assert(customer, "Customer not found.", 404);
    }
    let discount = 0,
      coupon = null;
    const redeem = integer(body.loyalty_points || 0);
    if (redeem) {
      assert(
        customer && !isPublic,
        "Staff must verify and select a customer for loyalty redemption.",
      );
      assert(
        !customer.loyalty_debt,
        "Loyalty points are temporarily offset by a refunded reward.",
      );
      assert(
        json(
          (await t("plans").where({ id: ctx.tenant.plan }).first()).features,
        ).includes("loyalty"),
        "Loyalty is unavailable on this plan.",
        402,
      );
      discount = redeem * ctx.tenant.loyalty_point_value_minor;
      assert(discount <= subtotal, "Redemption exceeds the item subtotal.");
      assert(
        (await availablePoints(t, customer.id)) >= redeem,
        "Insufficient unexpired points.",
        409,
      );
    }
    if (body.coupon_code) {
      assert(
        json(
          (await t("plans").where({ id: ctx.tenant.plan }).first()).features,
        ).includes("loyalty"),
        "Coupons are not available on this plan.",
        402,
      );
      assert(!redeem && !body.discount_minor, "Discounts cannot be combined.");
      coupon = await t("coupons")
        .where({
          ...scoped(ctx),
          code: String(body.coupon_code).trim().toUpperCase(),
          is_active: true,
        })
        .where("starts_at", "<=", utc())
        .where("ends_at", ">", utc())
        .first();
      assert(
        coupon &&
          coupon.uses < coupon.max_uses &&
          subtotal >= coupon.minimum_minor,
        "Coupon is invalid, expired, exhausted, or below minimum spend.",
      );
      discount = ratio(subtotal, coupon.percent_bps);
    }
    if (body.discount_minor) {
      assert(
        !isPublic && ["owner", "manager", "cashier"].includes(ctx.user?.role),
        "Manual discounts require a cashier or manager.",
        403,
      );
      assert(
        !redeem &&
          !coupon &&
          String(body.discount_reason || "").trim().length >= 3,
        "A discount reason is required; discounts cannot be combined.",
      );
      discount = integer(body.discount_minor, 0, subtotal);
    }
    let delivery = 0;
    if (channel === "delivery") {
      assert(
        String(body.address || "").trim().length >= 5,
        "Enter a delivery address.",
      );
      const zone = await t("delivery_zones")
        .where({
          ...scoped(ctx),
          id: integer(body.delivery_zone_id, 1),
          is_active: true,
        })
        .first();
      assert(
        zone && subtotal >= zone.minimum_minor,
        "Choose a delivery zone and meet its minimum order.",
      );
      delivery = zone.fee_minor;
    }
    let scheduled = null;
    if (body.scheduled_at) {
      const when = localTime(body.scheduled_at, branch);
      assert(
        when >= DateTime.utc().plus({ minutes: branch.lead_minutes }) &&
          when <= DateTime.utc().plus({ days: 7 }) &&
          inHours(when, branch) &&
          when.minute % branch.slot_minutes === 0,
        "Choose an open time slot within the next seven days.",
      );
      scheduled = sqlDate(when);
    }
    const phone = String(body.phone || customer?.phone || "").trim(),
      name = String(body.customer_name || customer?.name || "Guest").trim();
    assert(
      phone.length <= 30 && name.length > 0 && name.length <= 120,
      "Invalid guest details.",
    );
    assert(
      channel === "dine_in" || /^\+?[0-9 ()-]{7,30}$/.test(phone),
      "Enter a valid contact phone.",
    );
    assert(
      String(body.notes || "").length <= 1000 &&
        String(body.address || "").length <= 500,
      "Notes or address are too long.",
    );
    const net = subtotal - discount,
      tax = ratio(net, branch.tax_bps),
      service = ratio(net, branch.service_bps),
      total = integer(net + tax + service + delivery);
    const stock = [];
    for (const [id, need] of [...required].sort((a, b) => a[0] - b[0])) {
      const i = await t("ingredients")
        .where({ ...scoped(ctx), id })
        .forUpdate()
        .first();
      assert(
        quantity(i.quantity).gte(need),
        `Insufficient stock: ${i.name}.`,
        409,
      );
      stock.push({ i, need });
    }
    const data = {
      ...scoped(ctx),
      public_token: token(),
      idempotency_key: idem,
      request_hash: digest,
      customer_id: customer?.id || null,
      table_id: table?.id || null,
      created_by: ctx.user?.id || null,
      channel,
      status: !isPublic && body.hold ? "held" : "pending",
      customer_name: name,
      phone,
      notify_consent: Boolean(body.notify_consent),
      address: body.address || "",
      notes: body.notes || "",
      scheduled_at: scheduled,
      subtotal_minor: subtotal,
      discount_minor: discount,
      tax_minor: tax,
      service_minor: service,
      delivery_minor: delivery,
      total_minor: total,
      cost_minor: totalCost,
      loyalty_redeemed: redeem,
      currency: ctx.tenant.currency,
    };
    const [{ id }] = await t("orders").insert(data, "id");
    await t("order_items").insert(lines.map((l) => ({ ...l, order_id: id })));
    for (const { i, need } of stock) {
      await t("ingredients")
        .where({ id: i.id })
        .update({ quantity: quantity(i.quantity).minus(need).toString() });
      await t("stock_movements").insert({
        ...scoped(ctx),
        ingredient_id: i.id,
        order_id: id,
        user_id: ctx.user?.id || null,
        quantity: need.negated().toString(),
        cost_minor: i.cost_minor,
        kind: "sale",
        idempotency_key: `sale:${id}`,
      });
    }
    if (coupon)
      await t("coupons").where({ id: coupon.id }).increment("uses", 1);
    if (redeem) {
      assert(
        (await consumePoints(t, customer.id, redeem)) === 0,
        "Points changed. Try again.",
        409,
      );
      await t("loyalty_ledger").insert({
        tenant_id: ctx.tenant.id,
        customer_id: customer.id,
        order_id: id,
        points: -redeem,
        kind: "redeem",
        event_key: `redeem:${id}`,
      });
    }
    if (table)
      await t("tables").where({ id: table.id }).update({ status: "occupied" });
    await audit(t, ctx, "order_created", "order", id, {
      channel,
      discount_reason: body.discount_reason || "",
      total_minor: total,
    });
    if (data.notify_consent)
      await queue(
        t,
        ctx,
        `order:${id}:created`,
        phone,
        `Order #${id} received at ${branch.name}. Track: ${process.env.APP_URL}/track/${data.public_token}`,
      );
    return detail(ctx, id, t);
  });
}
async function setStatus(ctx, id, body) {
  return db.transaction(async (t) => {
    await lockBranch(t, ctx);
    const order = await t("orders")
      .where({ ...scoped(ctx), id })
      .forUpdate()
      .first();
    assert(order, "Order not found.", 404);
    if (order.status === body.status) return detail(ctx, id, t);
    assert(
      transitions[order.status]?.includes(body.status),
      "This order cannot move to that status.",
      409,
    );
    if (ctx.user.role === "kitchen")
      assert(
        ["accepted", "preparing", "ready"].includes(body.status),
        "Kitchen users cannot close or cancel orders.",
        403,
      );
    let patch = { status: body.status };
    const cancel = ["cancelled", "rejected"].includes(body.status);
    if (cancel) {
      assert(
        ["owner", "manager", "cashier", "waiter"].includes(ctx.user.role),
        "Cancellation is not permitted.",
        403,
      );
      assert(
        String(body.reason || "").trim().length >= 3 &&
          String(body.reason).length <= 500,
        "Enter a cancellation reason.",
      );
      assert(
        (await totals(t, id)) === 0,
        "Refund recorded payments before cancellation.",
        409,
      );
      patch.cancellation_reason = body.reason;
      if (["preparing", "ready"].includes(order.status)) {
        assert(
          body.confirm_waste === true,
          "Confirm that prepared food will be recorded as waste.",
        );
      } else if (!order.stock_returned) {
        for (const m of await t("stock_movements")
          .where({ order_id: id, kind: "sale" })
          .orderBy("ingredient_id")) {
          const i = await t("ingredients")
            .where({ id: m.ingredient_id })
            .forUpdate()
            .first();
          await t("ingredients")
            .where({ id: i.id })
            .update({
              quantity: quantity(i.quantity).minus(m.quantity).toString(),
            });
          await t("stock_movements").insert({
            ...scoped(ctx),
            ingredient_id: i.id,
            order_id: id,
            user_id: ctx.user.id,
            quantity: quantity(m.quantity).negated().toString(),
            cost_minor: m.cost_minor,
            kind: "return",
            reason: body.reason,
            idempotency_key: `return:${id}`,
          });
        }
        patch.stock_returned = true;
      }
    }
    if (finalStates.includes(body.status)) {
      const correct = {
        dine_in: "served",
        takeaway: "picked_up",
        delivery: "delivered",
      }[order.channel];
      assert(
        body.status === correct,
        "Choose the completion status for this order type.",
      );
      assert(
        (await totals(t, id)) >= order.total_minor,
        "Collect the full balance before completion.",
        409,
      );
      patch.completed_at = utc();
    }
    await t("orders").where({ id }).update(patch);
    Object.assign(order, patch);
    await reconcileLoyalty(t, ctx, order);
    if (order.table_id && (cancel || finalStates.includes(order.status))) {
      const others = await t("orders")
        .where({ table_id: order.table_id })
        .whereIn("status", activeStates)
        .first();
      if (!others)
        await t("tables")
          .where({ id: order.table_id })
          .update({ status: "cleaning" });
    }
    await audit(t, ctx, "order_status", "order", id, {
      status: body.status,
      reason: body.reason || "",
    });
    if (order.notify_consent)
      await queue(
        t,
        ctx,
        `order:${id}:${body.status}`,
        order.phone,
        `Order #${id} at ${ctx.branch.name} is ${body.status.replaceAll("_", " ")}.`,
      );
    return detail(ctx, id, t);
  });
}
async function payment(ctx, id, body) {
  return db.transaction(async (t) => {
    await lockBranch(t, ctx);
    const order = await t("orders")
      .where({ ...scoped(ctx), id })
      .forUpdate()
      .first();
    assert(order, "Order not found.", 404);
    const key = String(body.idempotency_key || "");
    assert(/^[\w-]{8,80}$/.test(key), "A payment request key is required.");
    const digest = fingerprint({ order_id: Number(id), ...body });
    const prev = await t("payments")
      .where({ ...scoped(ctx), idempotency_key: key })
      .first();
    if (prev) {
      assert(
        prev.request_hash === digest,
        "Payment request key was already used differently.",
        409,
      );
      return detail(ctx, id, t);
    }
    const kind = body.kind || "payment",
      method = body.method || "cash";
    assert(
      ["payment", "refund"].includes(kind) &&
        ["cash", "card", "bank_transfer"].includes(method),
      "Invalid payment type.",
    );
    const n = integer(body.amount_minor, 1),
      paid = await totals(t, id);
    if (kind === "refund") {
      assert(
        ["owner", "manager"].includes(ctx.user.role),
        "Only a manager can refund.",
        403,
      );
      assert(n <= paid, "Refund exceeds the collected balance.");
      assert(
        String(body.reason || "").trim().length >= 3,
        "Enter a refund reason.",
      );
    } else {
      assert(
        !["cancelled", "rejected", "held"].includes(order.status),
        "This order cannot accept payments.",
        409,
      );
      assert(
        n <= order.total_minor - paid,
        "Payment exceeds the outstanding balance.",
      );
    }
    let shift = null;
    const tendered = integer(body.tendered_minor || n, n);
    if (method === "cash") {
      shift = await t("cash_shifts")
        .where({ ...scoped(ctx), user_id: ctx.user.id })
        .whereNull("closed_at")
        .first();
      assert(shift, "Open your cash shift first.", 409);
    }
    assert(
      String(body.reason || "").length <= 400 &&
        String(body.reference || "").length <= 120,
      "Payment details are too long.",
    );
    await t("payments").insert({
      ...scoped(ctx),
      order_id: id,
      shift_id: shift?.id || null,
      user_id: ctx.user.id,
      kind,
      method,
      amount_minor: n,
      tendered_minor: tendered,
      reason: body.reason || "",
      reference: body.reference || "",
      idempotency_key: key,
      request_hash: digest,
    });
    await reconcileLoyalty(t, ctx, order);
    await audit(t, ctx, kind, "order", id, {
      method,
      amount_minor: n,
      reason: body.reason || "",
    });
    return detail(ctx, id, t);
  });
}
module.exports = {
  createOrder,
  setStatus,
  payment,
  detail,
  totals,
  availablePoints,
  activeStates,
  finalStates,
  transitions,
  queue,
  scoped,
};
