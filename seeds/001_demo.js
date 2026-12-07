const bcrypt = require("bcryptjs");
const { token, sqlDate, utc, DateTime } = require("../src/lib");
exports.seed = async (db) => {
  await db("plans")
    .insert([
      {
        id: "basic",
        price_cents: 2900,
        branch_limit: 1,
        user_limit: 5,
        features: JSON.stringify(["menu", "orders", "reservations"]),
      },
      {
        id: "pro",
        price_cents: 7900,
        branch_limit: 3,
        user_limit: 30,
        features: JSON.stringify([
          "menu",
          "orders",
          "reservations",
          "inventory",
          "attendance",
          "loyalty",
          "reports",
          "whatsapp",
        ]),
      },
      {
        id: "enterprise",
        price_cents: 19900,
        branch_limit: 50,
        user_limit: 500,
        features: JSON.stringify([
          "menu",
          "orders",
          "reservations",
          "inventory",
          "attendance",
          "loyalty",
          "reports",
          "whatsapp",
        ]),
      },
    ])
    .onConflict("id")
    .ignore();
  if (process.env.NODE_ENV === "production") return;
  if (await db("tenants").where({ slug: "ember-group" }).first()) return;
  const pw = process.env.DEMO_PASSWORD;
  if (!pw || Buffer.byteLength(pw) < 12 || Buffer.byteLength(pw) > 72)
    throw Error("Set DEMO_PASSWORD to 12–72 bytes or run npm run setup.");
  const password_hash = await bcrypt.hash(pw, 12);
  await db.transaction(async (t) => {
    const [{ id: tenant }] = await t("tenants").insert({
      name: "Ember Hospitality",
      slug: "ember-group",
      plan: "pro",
      subscription_status: "active",
      currency: "PKR",
      loyalty_tiers: JSON.stringify([
        { name: "Member", points: 0 },
        { name: "Gold", points: 500 },
        { name: "Platinum", points: 1500 },
      ]),
    }, "id");
    const [{ id: other }] = await t("tenants").insert({
      name: "Quiet Lane Demo",
      slug: "quiet-lane",
      plan: "basic",
      subscription_status: "active",
      currency: "PKR",
    }, "id");
    const branches = [];
    for (const [name, slug] of [
      ["Ember Kitchen · Gulberg", "ember-gulberg"],
      ["Ember Café · Liberty", "ember-liberty"],
      ["Ember Cloud Kitchen", "ember-cloud"],
    ]) {
      const [{ id }] = await t("branches").insert({
        tenant_id: tenant,
        name,
        slug,
        timezone: "Asia/Karachi",
        opens_at: "00:00",
        closes_at: "23:59",
        address: "Demo restaurant · Lahore",
        phone: "+923000000000",
      }, "id");
      branches.push(id);
    }
    await t("branches").insert({
      tenant_id: other,
      name: "Quiet Lane",
      slug: "quiet-lane-main",
      opens_at: "00:00",
      closes_at: "23:59",
    });
    const staff = {};
    for (const role of [
      "owner",
      "manager",
      "cashier",
      "waiter",
      "kitchen",
      "inventory",
    ]) {
      const [{ id }] = await t("users").insert({
        tenant_id: tenant,
        name: role === "owner" ? "Moin · Demo Owner" : `Demo ${role}`,
        email: `${role}@restaurantos.local`,
        password_hash,
        role,
      }, "id");
      staff[role] = id;
      await t("user_branches").insert(
        (role === "owner" ? branches : [branches[0]]).map((branch_id) => ({
          user_id: id,
          branch_id,
        })),
      );
    }
    await t("users").insert([
      {
        tenant_id: other,
        name: "Other restaurant owner",
        email: "other@restaurantos.local",
        password_hash,
        role: "owner",
      },
      {
        tenant_id: null,
        name: "Platform Admin",
        email: "platform@restaurantos.local",
        password_hash,
        role: "superadmin",
      },
    ]);
    const customers = [];
    for (const [i, name] of [
      "Ayesha Khan",
      "Omar Ali",
      "Sara Ahmed",
      "Hassan Raza",
      "Nida Malik",
    ].entries()) {
      const [{ id }] = await t("customers").insert({
        tenant_id: tenant,
        name,
        phone: `+92300111000${i}`,
        preferences: i === 0 ? "Window seat" : "",
        allergies: i === 1 ? "Peanuts" : "",
        tags: i === 0 ? "regular" : "",
      }, "id");
      customers.push(id);
    }
    for (const branch_id of branches) {
      const sc = { tenant_id: tenant, branch_id };
      const tables = [];
      for (let i = 1; i <= 8; i++) {
        const [{ id }] = await t("tables").insert({
          ...sc,
          name: `T${String(i).padStart(2, "0")}`,
          section: i > 5 ? "Terrace" : "Main floor",
          capacity: i % 3 === 0 ? 6 : 4,
          public_token: token(),
        }, "id");
        tables.push(id);
      }
      const cats = [];
      for (const [name, sort_order] of [
        ["House favourites", 0],
        ["Burgers & wraps", 1],
        ["Café", 2],
        ["Sides & desserts", 3],
      ]) {
        const [{ id }] = await t("categories").insert({ ...sc, name, sort_order }, "id");
        cats.push(id);
      }
      const ing = [];
      for (const [name, unit, quantity, cost, low] of [
        ["Chicken", "g", 30000, 1.2, 3000],
        ["Beef patty", "pcs", 150, 25000, 20],
        ["Brioche bun", "pcs", 160, 8000, 20],
        ["Coffee beans", "g", 5000, 4, 500],
        ["Milk", "ml", 20000, 0.25, 2000],
        ["Potatoes", "g", 20000, 0.2, 2000],
        ["Rice", "g", 20000, 0.4, 2000],
        ["Chocolate brownie", "pcs", 6, 15000, 10],
      ]) {
        const [{ id }] = await t("ingredients").insert({
          ...sc,
          name,
          unit,
          quantity,
          cost_minor: cost,
          low_threshold: low,
        }, "id");
        ing.push(id);
        await t("stock_movements").insert({
          ...sc,
          ingredient_id: id,
          quantity,
          cost_minor: cost,
          kind: "receipt",
          reason: "Fictional demo opening stock",
          idempotency_key: `seed:${id}`,
        });
      }
      const menu = [];
      const specs = [
        [
          "Grilled chicken bowl",
          85000,
          0,
          "Lemon herb chicken, seasoned rice and crisp greens",
          [
            [0, 180],
            [6, 180],
          ],
          "",
        ],
        [
          "The smash burger",
          99000,
          1,
          "Double smashed beef, house sauce and a toasted brioche bun",
          [
            [1, 1],
            [2, 1],
          ],
          "Gluten, dairy",
        ],
        [
          "Chicken wrap",
          69000,
          1,
          "Grilled chicken, fresh slaw and garlic dressing",
          [[0, 150]],
          "Gluten, dairy",
        ],
        [
          "Flat white",
          45000,
          2,
          "A double espresso with silky steamed milk",
          [
            [3, 18],
            [4, 180],
          ],
          "Dairy",
        ],
        [
          "Iced latte",
          49000,
          2,
          "Espresso, cold milk and ice",
          [
            [3, 18],
            [4, 220],
          ],
          "Dairy",
        ],
        [
          "House fries",
          35000,
          3,
          "Golden fries with our house seasoning",
          [[5, 200]],
          "",
        ],
        [
          "Chocolate brownie",
          42000,
          3,
          "Rich chocolate, soft centre and a crisp top",
          [[7, 1]],
          "Gluten, dairy, eggs",
        ],
        [
          "Chicken biryani",
          78000,
          0,
          "Fragrant basmati rice and slow cooked chicken",
          [
            [0, 180],
            [6, 220],
          ],
          "Dairy",
        ],
      ];
      for (const [
        name,
        price_minor,
        cat,
        description,
        recipe,
        allergens,
      ] of specs) {
        const [{ id }] = await t("menu_items").insert({
          ...sc,
          category_id: cats[cat],
          name,
          price_minor,
          description,
          allergens,
          station: cat === 2 ? "Bar" : "Kitchen",
          requires_variant: name === "Flat white",
        }, "id");
        menu.push({ id, name, price_minor, recipe, cat, allergens });
        await t("recipes").insert(
          recipe.map(([index, quantity]) => ({
            ...sc,
            item_id: id,
            ingredient_id: ing[index],
            quantity,
          })),
        );
      }
      await t("menu_options").insert([
        {
          ...sc,
          item_id: menu[1].id,
          name: "Extra cheese",
          kind: "addon",
          price_minor: 12000,
        },
        {
          ...sc,
          item_id: menu[3].id,
          name: "Regular",
          kind: "variant",
          price_minor: 0,
        },
        {
          ...sc,
          item_id: menu[3].id,
          name: "Large",
          kind: "variant",
          price_minor: 12000,
        },
      ]);
      await t("suppliers").insert({
        ...sc,
        name: "Fresh Market · Demo",
        phone: "+923000000001",
        notes: "Fictional supplier",
      });
      await t("delivery_zones").insert({
        ...sc,
        name: "Local delivery",
        fee_minor: 15000,
        minimum_minor: 50000,
      });
      await t("coupons").insert({
        ...sc,
        code: "WELCOME10",
        percent_bps: 1000,
        minimum_minor: 50000,
        starts_at: sqlDate(DateTime.utc().minus({ days: 1 })),
        ends_at: sqlDate(DateTime.utc().plus({ years: 1 })),
        max_uses: 1000,
      });
      await t("expenses").insert({
        ...sc,
        category: "Utilities",
        description: "Fictional demo utility expense",
        amount_minor: 850000,
        expense_date: DateTime.now().setZone("Asia/Karachi").toISODate(),
      });
      if (branch_id === branches[0])
        for (let n = 0; n < 18; n++) {
          const item = menu[n % 6],
            qty = (n % 3) + 1,
            done = n < 15,
            status = done
              ? ["served", "picked_up", "delivered"][n % 3]
              : ["pending", "accepted", "preparing"][n - 15],
            channel = ["dine_in", "takeaway", "delivery"][n % 3];
          const when = sqlDate(
            DateTime.utc().minus({
              days: done ? n % 7 : 0,
              minutes: done ? n * 10 : (18 - n) * 3,
            }),
          );
          let cost = 0;
          for (const [index, amount] of item.recipe) {
            const i = await t("ingredients").where({ id: ing[index] }).first();
            cost += Number(i.cost_minor) * amount * qty;
            await t("ingredients")
              .where({ id: i.id })
              .decrement("quantity", amount * qty);
          }
          cost = Math.round(cost);
          const total = item.price_minor * qty;
          const [{ id }] = await t("orders").insert({
            ...sc,
            public_token: token(),
            idempotency_key: `demo-order-${n}`,
            request_hash: "demo",
            customer_id: customers[n % 5],
            created_by: staff.cashier,
            channel,
            status,
            customer_name: ["Ayesha", "Omar", "Sara", "Hassan", "Nida"][n % 5],
            phone: "+923000000000",
            subtotal_minor: total,
            total_minor: total,
            cost_minor: cost,
            currency: "PKR",
            created_at: when,
            completed_at: done ? when : null,
          }, "id");
          await t("order_items").insert({
            order_id: id,
            item_id: item.id,
            name: item.name,
            category_name: [
              "House favourites",
              "Burgers & wraps",
              "Café",
              "Sides & desserts",
            ][item.cat],
            station: item.cat === 2 ? "Bar" : "Kitchen",
            allergens: item.allergens,
            options: "[]",
            quantity: qty,
            unit_minor: item.price_minor,
            line_minor: total,
            cost_minor: cost,
          });
          for (const [index, amount] of item.recipe) {
            const i = await t("ingredients").where({ id: ing[index] }).first();
            await t("stock_movements").insert({
              ...sc,
              ingredient_id: i.id,
              order_id: id,
              quantity: -amount * qty,
              cost_minor: i.cost_minor,
              kind: "sale",
              reason: "Fictional demo order",
              idempotency_key: `sale:${id}`,
              created_at: when,
            });
          }
          if (done)
            await t("payments").insert({
              ...sc,
              order_id: id,
              user_id: staff.cashier,
              kind: "payment",
              method: n % 2 ? "card" : "bank_transfer",
              amount_minor: total,
              tendered_minor: total,
              idempotency_key: `demo-payment-${id}`,
              request_hash: "demo",
              reference: "Fictional demo payment",
              created_at: when,
            });
        }
    }
  });
};
