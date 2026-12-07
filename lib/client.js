let csrf = "",
  refreshing = null;
export const key = () => crypto.randomUUID();
export async function api(
  path,
  { method = "GET", body, branch, retry = true } = {},
) {
  if (method !== "GET" && !csrf) {
    const r = await fetch("/api/v1/auth/csrf");
    const d = await r.json();
    csrf = d.csrf;
  }
  const headers = {};
  if (branch) headers["X-Branch-ID"] = String(branch);
  if (method !== "GET") headers["X-CSRF-Token"] = csrf;
  const form = typeof FormData !== "undefined" && body instanceof FormData;
  if (body && !form) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/v1" + path, {
    method,
    headers,
    credentials: "same-origin",
    ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
  });
  if (
    response.status === 401 &&
    retry &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/refresh") &&
    !path.startsWith("/public/")
  ) {
    try {
      if (!refreshing)
        refreshing = api("/auth/refresh", {
          method: "POST",
          retry: false,
        }).finally(() => {
          refreshing = null;
        });
      await refreshing;
      return api(path, { method, body, branch, retry: false });
    } catch {
      if (typeof window !== "undefined") window.location.assign("/login");
    }
  }
  const result = await response
    .json()
    .catch(() => ({ error: "Unexpected server response." }));
  if (!response.ok) {
    if (response.status === 403 && result.error?.includes("Security token"))
      csrf = "";
    const error = new Error(result.error || "Request failed.");
    error.status = response.status;
    throw error;
  }
  return result;
}
export function money(value, currency = "PKR") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value || 0) / 100);
}
export function datetime(value, zone = "Asia/Karachi") {
  if (!value) return "—";
  const d = new Date(
    value.includes("T") ? value : value.replace(" ", "T") + "Z",
  );
  return Number.isNaN(d.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: zone,
      }).format(d);
}
export function localInput(value, zone = "Asia/Karachi") {
  if (!value) return "";
  const d = new Date(
    value.includes("T") ? value : value.replace(" ", "T") + "Z",
  );
  return new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  })
    .format(d)
    .replace(" ", "T");
}
export const label = (value) =>
  String(value || "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (s) => s.toUpperCase());
