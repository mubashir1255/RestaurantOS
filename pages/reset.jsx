import { useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { api } from "../lib/client";
import { Field, ErrorBox } from "../components/ui";
export default function Reset() {
  const router = useRouter(),
    [value, setValue] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false);
  const token = router.query.token;
  return (
    <main className="standalone">
      <div className="card">
        <h1>{token ? "Choose a new password" : "Reset your password"}</h1>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await api(token ? "/auth/reset" : "/auth/forgot", {
                method: "POST",
                body: token ? { token, password: value } : { email: value },
              });
              setMessage(
                token ? "Password updated. You can now sign in." : r.message,
              );
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          <ErrorBox error={error} />
          {message ? (
            <p className="success">{message}</p>
          ) : (
            <>
              <Field
                label={token ? "New password (12–72 bytes)" : "Email address"}
              >
                <input
                  type={token ? "password" : "email"}
                  value={value}
                  required
                  minLength={token ? 12 : undefined}
                  onChange={(e) => setValue(e.target.value)}
                />
              </Field>
              <button disabled={busy}>
                {busy
                  ? "Please wait…"
                  : token
                    ? "Update password"
                    : "Send reset link"}
              </button>
            </>
          )}
          <p>
            <Link href="/login">Back to sign in</Link>
          </p>
        </form>
      </div>
    </main>
  );
}
