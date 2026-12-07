import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  LayoutDashboard,
  ReceiptText,
  UtensilsCrossed,
  ChefHat,
  CalendarDays,
  Armchair,
  Package,
  ShoppingBag,
  Users,
  UserRoundCheck,
  Clock,
  Wallet,
  ChartNoAxesCombined,
  MessageSquare,
  Settings,
  Menu,
  LogOut,
  Store,
} from "lucide-react";
import { api, label } from "../lib/client";
import { Loading, ErrorBox } from "./ui";
export const navigation = [
  ["dashboard", "Overview", LayoutDashboard, "dashboard"],
  ["pos", "Point of sale", UtensilsCrossed, "sell"],
  ["orders", "Orders", ReceiptText, "orders"],
  ["kitchen", "Kitchen display", ChefHat, "orders"],
  ["menu", "Menu", ShoppingBag, "menu"],
  ["reservations", "Reservations", CalendarDays, "reservations"],
  ["tables", "Tables & QR", Armchair, "reservations"],
  ["inventory", "Inventory", Package, "inventory"],
  ["purchases", "Purchases", ShoppingBag, "inventory"],
  ["customers", "Customers", Users, "customers"],
  ["staff", "Staff & shifts", UserRoundCheck, "staff"],
  ["attendance", "Attendance", Clock, "attendance"],
  ["cash", "Cash register", Wallet, "sell"],
  ["reports", "Reports", ChartNoAxesCombined, "reports"],
  ["notifications", "Notifications", MessageSquare, "notifications"],
  ["settings", "Settings", Settings, "settings"],
];
export default function Frame({ children, module }) {
  const router = useRouter(),
    [profile, setProfile] = useState(null),
    [branchId, setBranchId] = useState(null),
    [error, setError] = useState(null),
    [open, setOpen] = useState(false);
  useEffect(() => {
    api("/auth/me")
      .then((p) => {
        if (p.user.role === "superadmin") {
          router.replace("/platform");
          return;
        }
        setProfile(p);
        const saved = Number(localStorage.getItem("restaurantos.branch"));
        setBranchId(
          p.branches.some((b) => b.id === saved) ? saved : p.branches[0]?.id,
        );
      })
      .catch(setError);
  }, []);
  if (error)
    return (
      <main className="standalone">
        <ErrorBox error={error} />
        <Link href="/login">Sign in</Link>
      </main>
    );
  if (!profile) return <Loading />;
  const branch = profile.branches.find((b) => b.id === branchId);
  if (!branch)
    return (
      <main className="standalone">
        <h1>No branch assigned</h1>
        <p>Ask your restaurant owner to assign your account to a branch.</p>
        <button
          onClick={async () => {
            await api("/auth/logout", { method: "POST" });
            location.assign("/login");
          }}
        >
          Sign out
        </button>
      </main>
    );
  const allowed = navigation.filter((n) => profile.permissions.includes(n[3]));
  const selected = allowed.find((n) => n[0] === module);
  const ctx = { ...profile, branch };
  return (
    <div className="app-shell">
      <aside className={"sidebar " + (open ? "open" : "")}>
        <Link className="brand" href={"/admin/" + allowed[0]?.[0]}>
          <span className="brand-mark">
            <UtensilsCrossed size={24} />
          </span>
          Restaurant<span>OS</span>
        </Link>
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {allowed.map(([id, name, Icon]) => (
            <Link
              key={id}
              href={"/admin/" + id}
              className={module === id ? "active" : ""}
              onClick={() => setOpen(false)}
            >
              <Icon size={19} />
              {name}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="plan-label">{label(profile.tenant.plan)} plan</span>
          <small>{profile.tenant.name}</small>
        </div>
      </aside>
      {open && (
        <button
          aria-label="Close navigation"
          className="nav-shade"
          onClick={() => setOpen(false)}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            className="icon mobile-only"
            aria-label="Open navigation"
            onClick={() => setOpen(!open)}
          >
            <Menu />
          </button>
          <label className="branch-picker">
            <Store size={18} />
            <select
              aria-label="Branch"
              value={branchId}
              onChange={(e) => {
                const id = Number(e.target.value);
                setBranchId(id);
                localStorage.setItem("restaurantos.branch", String(id));
              }}
            >
              {profile.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <div className="profile">
            <span className="avatar">{profile.user.name[0]}</span>
            <div>
              <strong>{profile.user.name}</strong>
              <small>{label(profile.user.role)}</small>
            </div>
            <button
              className="icon"
              aria-label="Sign out"
              onClick={async () => {
                await api("/auth/logout", { method: "POST" });
                location.assign("/login");
              }}
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>
        <main className="content">
          {selected ? (
            children(ctx)
          ) : (
            <>
              <h1>Access unavailable</h1>
              <p>Your role does not include this page.</p>
              <Link href={"/admin/" + allowed[0]?.[0]}>
                Open your workspace
              </Link>
            </>
          )}
        </main>
        <footer className="app-footer">
          RestaurantOS <span>{branch.timezone}</span>
        </footer>
      </div>
    </div>
  );
}
