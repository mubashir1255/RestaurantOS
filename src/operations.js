const db = require("./db");
const bcrypt = require("bcryptjs");
const {
  assert,
  integer,
  quantity,
  Decimal,
  token,
  fingerprint,
  json,
  utc,
  sqlDate,
  DateTime,
  localTime,
  inHours,
  lockBranch,
  audit,
} = require("./lib");
const { validPassword } = require("./auth");
const { scoped, activeStates, queue } = require("./orders");
const units = {
  g: ["mass", 1],
  kg: ["mass", 1000],
  ml: ["volume", 1],
  l: ["volume", 1000],
  pcs: ["count", 1],
};
function convert(value, from, to) {
  assert(
    units[from] && units[to] && units[from][0] === units[to][0],
    "Units are not compatible.",
  );
  return quantity(value)
    .mul(units[from][1])
    .div(units[to][1])
    .toDecimalPlaces(3);
}
async function stockMovement(ctx, b) {
  return db.transaction(async (t) => {
    const kind = b.kind || "receipt";
    assert(
      ["receipt", "adjustment", "waste", "transfer"].includes(kind),
      "Invalid stock movement.",
    );
    const key = String(b.idempotency_key || "");
    assert(/^[\w-]{8,80}$/.test(key), "A stock request key is required.");
    let dest = null;
    if (kind === "transfer") {
      assert(
        ctx.user.role === "owner",
        "Only owners can transfer between branches.",
        403,
      );
      dest = await t("branches")
        .where({
          tenant_id: ctx.tenant.id,
          id: integer(b.destination_branch_id, 1),
          is_active: true,
        })
        .first();
      assert(dest && dest.id !== ctx.branch.id, "Choose another branch.");
    }
    for (const id of [ctx.branch.id, ...(dest ? [dest.id] : [])].sort(
      (a, b) => a - b,
    ))
      await t("branches")
        .where({ id, tenant_id: ctx.tenant.id })
        .forUpdate()
        .first();
    const previous = await t("stock_movements")
      .where({ ...scoped(ctx), idempotency_key: key })
      .first();
    if (previous) {
      assert(
        previous.request_hash === fingerprint(b),
        "Stock request key was reused differently.",
        409,
      );
      return previous;
    }
    const i = await t("ingredients")
      .where({ ...scoped(ctx), id: integer(b.ingredient_id, 1) })
      .forUpdate()
      .first();
    assert(i, "Ingredient not found.", 404);
    let qty = convert(b.quantity, b.unit || i.unit, i.unit);
    assert(!qty.isZero(), "Enter a nonzero quantity.");
    if (kind !== "adjustment") assert(qty.gt(0), "Enter a positive quantity.");
    if (["waste", "transfer"].includes(kind)) qty = qty.negated();
    assert(quantity(i.quantity).plus(qty).gte(0), "Not enough stock.", 409);
    assert(
      String(b.reason || "").trim().length >= 3 &&
        String(b.reason).length <= 400,
      "Enter a stock movement reason.",
    );
    const cost = qty.gt(0)
      ? new Decimal(b.cost_minor ?? i.cost_minor)
      : new Decimal(i.cost_minor);
    assert(
      cost.isFinite() && cost.gte(0) && cost.lte(1e9),
      "Invalid unit cost.",
    );
    const current = quantity(i.quantity),
      next = current.plus(qty);
    const average =
      qty.gt(0) && next.gt(0)
        ? current.mul(i.cost_minor).plus(qty.mul(cost)).div(next)
        : new Decimal(i.cost_minor);
    await t("ingredients")
      .where({ id: i.id })
      .update({
        quantity: next.toString(),
        cost_minor: average.toDecimalPlaces(4).toString(),
      });
    const [{ id }] = await t("stock_movements").insert({
      ...scoped(ctx),
      ingredient_id: i.id,
      user_id: ctx.user.id,
      quantity: qty.toString(),
      cost_minor: cost.toDecimalPlaces(4).toString(),
      kind,
      reason: b.reason,
      idempotency_key: key,
      request_hash: fingerprint(b),
    }, "id");
    if (dest) {
      const d = await t("ingredients")
        .where({
          tenant_id: ctx.tenant.id,
          branch_id: dest.id,
          id: integer(b.destination_ingredient_id, 1),
        })
        .forUpdate()
        .first();
      assert(d, "Destination ingredient not found.", 404);
      const incoming = convert(qty.negated(), i.unit, d.unit),
        destCost = cost.mul(units[d.unit][1]).div(units[i.unit][1]),
        destNext = quantity(d.quantity).plus(incoming);
      await t("ingredients")
        .where({ id: d.id })
        .update({
          quantity: destNext.toString(),
          cost_minor: quantity(d.quantity)
            .mul(d.cost_minor)
            .plus(incoming.mul(destCost))
            .div(destNext)
            .toDecimalPlaces(4)
            .toString(),
        });
      await t("stock_movements").insert({
        tenant_id: ctx.tenant.id,
        branch_id: dest.id,
        ingredient_id: d.id,
        user_id: ctx.user.id,
        quantity: incoming.toString(),
        cost_minor: destCost.toDecimalPlaces(4).toString(),
        kind: "transfer",
        reason: b.reason,
        idempotency_key: key,
        request_hash: fingerprint(b),
      });
    }
    await audit(t, ctx, "stock_" + kind, "ingredient", i.id, {
      quantity: qty.toString(),
      reason: b.reason,
    });
    return { id };
  });
}
async function purchase(ctx, b, id) {
  return db.transaction(async (t) => {
    await lockBranch(t, ctx);
    if (id) {
      const po = await t("purchase_orders")
        .where({ ...scoped(ctx), id })
        .forUpdate()
        .first();
      assert(po, "Purchase order not found.", 404);
      if (po.status === "received") return po;
      assert(
        po.status === "ordered",
        "Purchase order cannot be received.",
        409,
      );
      for (const line of json(po.lines)) {
        const i = await t("ingredients")
          .where({ ...scoped(ctx), id: line.ingredient_id })
          .forUpdate()
          .first();
        const next = quantity(i.quantity).plus(line.quantity),
          cost = quantity(i.quantity)
            .mul(i.cost_minor)
            .plus(quantity(line.quantity).mul(line.cost_minor))
            .div(next);
        await t("ingredients")
          .where({ id: i.id })
          .update({
            quantity: next.toString(),
            cost_minor: cost.toDecimalPlaces(4).toString(),
          });
        await t("stock_movements").insert({
          ...scoped(ctx),
          ingredient_id: i.id,
          user_id: ctx.user.id,
          quantity: line.quantity,
          cost_minor: line.cost_minor,
          kind: "receipt",
          reason: `Purchase order #${id}`,
          idempotency_key: `po:${id}`,
        });
      }
      await t("purchase_orders")
        .where({ id })
        .update({ status: "received", received_at: utc() });
      await audit(t, ctx, "purchase_received", "purchase_order", id);
      return { ...po, status: "received" };
    }
    assert(
      await t("suppliers")
        .where({
          ...scoped(ctx),
          id: integer(b.supplier_id, 1),
          is_active: true,
        })
        .first(),
      "Supplier not found.",
    );
    assert(
      Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 100,
      "Add purchase order lines.",
    );
    assert(
      new Set(b.lines.map((x) => Number(x.ingredient_id))).size ===
        b.lines.length,
      "Use one line per ingredient.",
    );
    const lines = [];
    let total = new Decimal(0);
    for (const l of b.lines) {
      const i = await t("ingredients")
        .where({ ...scoped(ctx), id: integer(l.ingredient_id, 1) })
        .first();
      assert(i, "Ingredient not found.");
      const qty = quantity(l.quantity),
        cost = new Decimal(l.cost_minor);
      assert(
        qty.gt(0) && cost.isFinite() && cost.gte(0) && cost.lte(1e9),
        "Invalid purchase quantity or unit cost.",
      );
      lines.push({
        ingredient_id: i.id,
        name: i.name,
        unit: i.unit,
        quantity: qty.toString(),
        cost_minor: cost.toDecimalPlaces(4).toString(),
      });
      total = total.plus(qty.mul(cost));
    }
    const [{ id: idNew }] = await t("purchase_orders").insert({
      ...scoped(ctx),
      supplier_id: b.supplier_id,
      lines: JSON.stringify(lines),
      total_minor: integer(total.toDecimalPlaces(0).toNumber()),
      notes: String(b.notes || "").slice(0, 500),
    }, "id");
    await audit(t, ctx, "purchase_created", "purchase_order", idNew);
    return { id: idNew };
  });
}
async function reservation(ctx, b, id, isPublic = false) {
  return db.transaction(async (t) => {
    const branch = await lockBranch(t, ctx);
    const old = id
      ? await t("reservations")
          .where({ ...scoped(ctx), id })
          .first()
      : null;
    if (id) assert(old, "Reservation not found.", 404);
    const status = isPublic
      ? "confirmed"
      : b.status || old?.status || "confirmed";
    assert(
      [
        "confirmed",
        "seated",
        "completed",
        "cancelled",
        "no_show",
        "waitlist",
      ].includes(status),
      "Invalid reservation status.",
    );
    if (old && ["completed", "cancelled", "no_show"].includes(old.status))
      assert(
        old.status === status,
        "A closed reservation cannot be reopened.",
        409,
      );
    const start = b.starts_at
      ? localTime(b.starts_at, branch)
      : DateTime.fromSQL(old?.starts_at || "", { zone: "utc" }).setZone(
          branch.timezone,
        );
    assert(start.isValid, "Enter a reservation date and time.");
    const end = start.plus({ minutes: branch.reservation_minutes });
    if (!old)
      assert(
        start > DateTime.utc().minus({ minutes: 1 }) &&
          start < DateTime.utc().plus({ days: 90 }),
        "Choose a future reservation within 90 days.",
      );
    assert(
      inHours(start, branch) && inHours(end.minus({ seconds: 1 }), branch),
      "Reservation must fit within opening hours.",
    );
    const size = integer(b.party_size ?? old?.party_size, 1, 100);
    const tableId = b.table_id ?? old?.table_id;
    let table = null;
    if (status !== "waitlist") {
      table = await t("tables")
        .where({ ...scoped(ctx), id: integer(tableId, 1), is_active: true })
        .first();
      assert(
        table && table.capacity >= size,
        "Choose a table that fits the party.",
      );
      if (["confirmed", "seated"].includes(status)) {
        const overlap = await t("reservations")
          .where({ ...scoped(ctx), table_id: table.id })
          .whereIn("status", ["confirmed", "seated"])
          .where(
            "starts_at",
            "<",
            sqlDate(end.plus({ minutes: branch.reservation_buffer })),
          )
          .where(
            "ends_at",
            ">",
            sqlDate(start.minus({ minutes: branch.reservation_buffer })),
          )
          .modify((q) => {
            if (id) q.whereNot("id", id);
          })
          .first();
        assert(
          !overlap,
          "That table is reserved at this time. Choose another table or time.",
          409,
        );
      }
    }
    if (status === "seated" && old?.status !== "seated") {
      assert(
        table.status === "available",
        "The table is occupied or needs cleaning.",
        409,
      );
      await t("tables").where({ id: table.id }).update({ status: "occupied" });
    }
    if (
      old?.status === "seated" &&
      (status !== "seated" || old.table_id !== table?.id)
    ) {
      assert(
        !(await t("orders")
          .where({ table_id: old.table_id })
          .whereIn("status", activeStates)
          .first()),
        "Close active table orders before releasing this reservation.",
        409,
      );
      await t("tables")
        .where({ id: old.table_id })
        .update({ status: "cleaning" });
    }
    const name = String(b.name ?? old?.name ?? "").trim(),
      phone = String(b.phone ?? old?.phone ?? "").trim();
    assert(
      name.length > 0 &&
        name.length <= 120 &&
        /^\+?[0-9 ()-]{7,30}$/.test(phone),
      "Enter a guest name and contact phone.",
    );
    const row = {
      ...scoped(ctx),
      table_id: table?.id || null,
      name,
      phone,
      party_size: size,
      starts_at: sqlDate(start),
      ends_at: sqlDate(end),
      status,
      notes: String(b.notes ?? old?.notes ?? "").slice(0, 500),
      public_token: old?.public_token || token(),
      notify_consent: Boolean(b.notify_consent ?? old?.notify_consent),
    };
    if (id) await t("reservations").where({ id }).update(row);
    else [{ id }] = await t("reservations").insert(row, "id");
    await audit(t, ctx, "reservation_" + status, "reservation", id);
    if (row.notify_consent)
      await queue(
        t,
        ctx,
        `reservation:${id}:${status}`,
        phone,
        `${branch.name}: reservation for ${name}, ${size} guests on ${start.toFormat("dd LLL yyyy HH:mm")}, ${status}.`,
      );
    return { id, ...row };
  });
}
async function staffUser(ctx, b, id) {
  return db.transaction(async (t) => {
    await t("tenants").where({ id: ctx.tenant.id }).forUpdate().first();
    const old = id
      ? await t("users").where({ id, tenant_id: ctx.tenant.id }).first()
      : null;
    if (id) assert(old, "Staff member not found.", 404);
    assert(
      !old || old.role !== "owner",
      "Owner access must be changed by a platform administrator.",
      403,
    );
    assert(
      ctx.user.role === "owner" || old?.role !== "manager",
      "Managers cannot edit other managers.",
      403,
    );
    const role = b.role || old?.role;
    assert(
      ["manager", "cashier", "waiter", "kitchen", "inventory"].includes(role),
      "Invalid staff role.",
    );
    assert(
      ctx.user.role === "owner" || role !== "manager",
      "Only owners can appoint managers.",
      403,
    );
    const name = String(b.name ?? old?.name ?? "").trim(),
      email = String(b.email ?? old?.email ?? "")
        .trim()
        .toLowerCase();
    assert(
      name.length > 0 &&
        name.length <= 120 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
        email.length <= 190,
      "Enter a name and valid email.",
    );
    const branches = (b.branch_ids || []).map((x) => integer(x, 1));
    assert(
      branches.length && new Set(branches).size === branches.length,
      "Assign at least one branch.",
    );
    const allowed = await t("branches")
      .where({ tenant_id: ctx.tenant.id, is_active: true })
      .modify((q) => {
        if (ctx.user.role !== "owner")
          q.whereIn(
            "id",
            t("user_branches")
              .select("branch_id")
              .where({ user_id: ctx.user.id }),
          );
      });
    assert(
      branches.every((id) => allowed.some((a) => a.id === id)),
      "A selected branch is not assigned to you.",
      403,
    );
    if (old && ctx.user.role !== "owner") {
      const assigned = await t("user_branches").where({ user_id: old.id });
      assert(
        assigned.every((a) => allowed.some((x) => x.id === a.branch_id)),
        "This staff member has access outside your assigned branches.",
        403,
      );
    }
    const active =
      b.is_active === undefined
        ? Boolean(old?.is_active ?? true)
        : Boolean(b.is_active);
    assert(
      !(Number(id) === ctx.user.id && !active),
      "You cannot deactivate your own account.",
    );
    if (active && !old?.is_active) {
      const count = await t("users")
          .where({ tenant_id: ctx.tenant.id, is_active: true })
          .count({ n: "id" })
          .first(),
        plan = await t("plans").where({ id: ctx.tenant.plan }).first();
      assert(
        count.n < plan.user_limit,
        "This subscription has reached its staff limit.",
        402,
      );
    }
    const row = {
      tenant_id: ctx.tenant.id,
      name,
      email,
      role,
      is_active: active,
    };
    if (b.password)
      row.password_hash = await bcrypt.hash(validPassword(b.password), 12);
    if (!old) assert(row.password_hash, "A password is required.");
    if (old) {
      await t("users").where({ id }).update(row);
      await t("sessions").where({ user_id: id }).update({ revoked: true });
      await t("user_branches").where({ user_id: id }).del();
    } else [{ id }] = await t("users").insert(row, "id");
    await t("user_branches").insert(
      branches.map((branch_id) => ({ user_id: id, branch_id })),
    );
    await audit(t, ctx, "staff_saved", "user", id, {
      role,
      is_active: active,
      branch_ids: branches,
    });
    return { id };
  });
}
async function attendance(ctx, b, id) {
  return db.transaction(async (t) => {
    const userId = integer(b.user_id || ctx.user.id, 1);
    assert(
      userId === ctx.user.id || ["owner", "manager"].includes(ctx.user.role),
      "You may only clock yourself.",
      403,
    );
    const user = await t("users")
      .where({ id: userId, tenant_id: ctx.tenant.id, is_active: true })
      .forUpdate()
      .first();
    assert(user, "Staff member not found.", 404);
    assert(
      user.role === "owner" ||
        (await t("user_branches")
          .where({ user_id: userId, branch_id: ctx.branch.id })
          .first()),
      "Staff member is not assigned to this branch.",
      403,
    );
    if (id) {
      assert(
        ["owner", "manager"].includes(ctx.user.role),
        "Only managers can correct attendance.",
        403,
      );
      const row = await t("attendance")
        .where({ ...scoped(ctx), id, user_id: userId })
        .first();
      assert(row && row.clock_out, "Only closed attendance can be corrected.");
      const start = localTime(b.clock_in, ctx.branch),
        end = localTime(b.clock_out, ctx.branch),
        seconds = integer(b.break_seconds || 0);
      assert(
        end > start &&
          end.diff(start, "hours").hours <= 24 &&
          seconds <= end.diff(start, "seconds").seconds,
        "Invalid attendance times.",
      );
      const overlap = await t("attendance")
        .where({ tenant_id: ctx.tenant.id, user_id: userId })
        .whereNot({ id })
        .where("clock_in", "<", sqlDate(end))
        .where((q) =>
          q.whereNull("clock_out").orWhere("clock_out", ">", sqlDate(start)),
        )
        .first();
      assert(!overlap, "Attendance overlaps another session.", 409);
      assert(
        String(b.reason || "").trim().length >= 3,
        "A correction reason is required.",
      );
      await t("attendance")
        .where({ id })
        .update({
          clock_in: sqlDate(start),
          clock_out: sqlDate(end),
          break_seconds: seconds,
          correction_reason: String(b.reason).slice(0, 400),
        });
      await audit(t, ctx, "attendance_corrected", "attendance", id, {
        before: row,
        reason: b.reason,
      });
      return { id };
    }
    const open = await t("attendance")
      .where({ user_id: userId })
      .whereNull("clock_out")
      .first();
    const now = utc();
    if (b.action === "in") {
      assert(!open, "An attendance session is already open.", 409);
      const [{ id: newId }] = await t("attendance").insert({
        ...scoped(ctx),
        user_id: userId,
        clock_in: now,
      }, "id");
      await audit(t, ctx, "clock_in", "attendance", newId);
      return { id: newId };
    }
    assert(
      open && open.branch_id === ctx.branch.id,
      "No open attendance session at this branch.",
      409,
    );
    if (b.action === "break") {
      assert(!open.break_started, "A break is already active.");
      await t("attendance")
        .where({ id: open.id })
        .update({ break_started: now });
    } else if (["resume", "out"].includes(b.action)) {
      if (b.action === "resume")
        assert(open.break_started, "No break is active.");
      const delta = open.break_started
        ? Math.max(
            0,
            Math.floor(
              DateTime.utc().diff(
                DateTime.fromSQL(open.break_started, { zone: "utc" }),
                "seconds",
              ).seconds,
            ),
          )
        : 0;
      await t("attendance")
        .where({ id: open.id })
        .update({
          break_seconds: open.break_seconds + delta,
          break_started: null,
          ...(b.action === "out" ? { clock_out: now } : {}),
        });
    } else assert(false, "Invalid attendance action.");
    await audit(t, ctx, "clock_" + b.action, "attendance", open.id);
    return { id: open.id };
  });
}
async function schedule(ctx, b) {
  return db.transaction(async (t) => {
    const user = await t("users")
      .where({
        id: integer(b.user_id, 1),
        tenant_id: ctx.tenant.id,
        is_active: true,
      })
      .forUpdate()
      .first();
    assert(user, "Staff member not found.");
    assert(
      user.role === "owner" ||
        (await t("user_branches")
          .where({ user_id: user.id, branch_id: ctx.branch.id })
          .first()),
      "Staff member is not assigned to this branch.",
    );
    const start = localTime(b.starts_at, ctx.branch),
      end = localTime(b.ends_at, ctx.branch);
    assert(
      end > start && end.diff(start, "hours").hours <= 24,
      "Shift must be between zero and 24 hours.",
    );
    assert(
      !(await t("staff_shifts")
        .where({ user_id: user.id })
        .where("starts_at", "<", sqlDate(end))
        .where("ends_at", ">", sqlDate(start))
        .first()),
      "Shift overlaps an existing shift.",
      409,
    );
    const [{ id }] = await t("staff_shifts").insert({
      ...scoped(ctx),
      user_id: user.id,
      starts_at: sqlDate(start),
      ends_at: sqlDate(end),
      notes: String(b.notes || "").slice(0, 500),
    }, "id");
    await audit(t, ctx, "shift_scheduled", "staff_shift", id);
    return { id };
  });
}
module.exports = {
  stockMovement,
  purchase,
  reservation,
  staffUser,
  attendance,
  schedule,
  convert,
};
