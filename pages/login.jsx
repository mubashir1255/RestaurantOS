import { useState } from "react";
import Link from "next/link";
import { UtensilsCrossed, Eye, EyeOff } from "lucide-react";
import { api } from "../lib/client";
import { Field, ErrorBox } from "../components/ui";
import { navigation } from "../components/Frame";
export default function Login() {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const p = await api("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      location.assign(
        p.user.role === "superadmin"
          ? "/platform"
          : "/admin/" +
              navigation.find((n) => p.permissions.includes(n[3]))?.[0],
      );
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <section className="login-story">
        <div className="brand">
          <span className="brand-mark">
            <UtensilsCrossed />
          </span>
          Restaurant<span>OS</span>
        </div>
        <div>
          <span className="eyebrow">YOUR RESTAURANT. CONNECTED.</span>
          <h1>
            Great service starts
            <br />
            behind the scenes.
          </h1>
          <p>
            Orders, your kitchen, your team and your guests.
            <br />
            One workspace to keep everything moving.
          </p>
          <div className="login-stats">
            <div>
              <strong>01</strong>
              <span>Connected workspace</span>
            </div>
            <div>
              <strong>Every</strong>
              <span>Branch, together</span>
            </div>
          </div>
        </div>
        <small>Built for cafés, restaurants and cloud kitchens.</small>
      </section>
      <section className="login-form">
        <form onSubmit={submit}>
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Sign in to your workspace</h2>
          <p>Use the account provided by your restaurant owner.</p>
          <ErrorBox error={error} />
          <Field label="Email address">
            <input
              type="email"
              autoComplete="username"
              value={email}
              required
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@restaurant.com"
            />
          </Field>
          <Field label="Password">
            <div className="password-input">
              <input
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                required
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="icon"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </Field>
          <Link className="forgot" href="/reset">
            Forgot your password?
          </Link>
          <button className="full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <small>RestaurantOS · All your operations, in one place.</small>
      </section>
    </div>
  );
}
