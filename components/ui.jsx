import { useEffect, useRef, useState } from "react";
import {
  X,
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  LoaderCircle,
} from "lucide-react";
import { api, money, label, localInput } from "../lib/client";
export function ErrorBox({ error }) {
  return error ? (
    <div className="error" role="alert">
      <AlertCircle size={18} />
      {String(error.message || error)}
    </div>
  ) : null;
}
export function Loading() {
  return (
    <div className="empty" role="status">
      <LoaderCircle className="spin" size={24} />
      Loading…
    </div>
  );
}
export function Empty({ children = "No records yet." }) {
  return <div className="empty">{children}</div>;
}
export function Badge({ children }) {
  return (
    <span className={"badge " + String(children).replaceAll(" ", "_")}>
      {label(children)}
    </span>
  );
}
export function Modal({ title, children, onClose, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} onCancel={onClose}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close dialog" onClick={onClose}>
          <X size={21} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Field({ label: caption, children, hint }) {
  return (
    <label className="field">
      <span>{caption}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Heading({ title, subtitle, children }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = "Search records…",
}) {
  return (
    <label className="search">
      <Search size={18} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </label>
  );
}
export function DataTable({ columns, rows, actions }) {
  if (!rows?.length) return <Empty />;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key}>{c.title || label(c.key)}</th>
            ))}
            {actions && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id || i}>
              {columns.map((c) => (
                <td key={c.key}>
                  {c.render ? c.render(row) : String(row[c.key] ?? "—")}
                </td>
              ))}
              {actions && (
                <td>
                  <div className="actions nowrap">{actions(row)}</div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pager({ data, onPage }) {
  if (!data || data.total <= data.limit) return null;
  return (
    <div className="pager">
      <span>
        {data.total} records · Page {data.page} of{" "}
        {Math.ceil(data.total / data.limit)}
      </span>
      <button
        className="secondary"
        disabled={data.page <= 1}
        onClick={() => onPage(data.page - 1)}
      >
        <ChevronLeft size={16} />
        Previous
      </button>
      <button
        className="secondary"
        disabled={data.page * data.limit >= data.total}
        onClick={() => onPage(data.page + 1)}
      >
        Next
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
export function useData(path, branch, refresh = 0) {
  const [data, setData] = useState(null),
    [error, setError] = useState(null);
  useEffect(() => {
    let active = true;
    if (!path) return;
    setError(null);
    api(path, { branch })
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e);
      });
    return () => {
      active = false;
    };
  }, [path, branch, refresh]);
  return { data, error };
}
export function Editor({
  title,
  fields,
  initial = {},
  onSave,
  onClose,
  branch,
  zone = "Asia/Karachi",
}) {
  const [value, setValue] = useState(() =>
      Object.fromEntries(
        fields.map((f) => {
          let v =
            initial[f.key] ?? f.default ?? (f.type === "boolean" ? false : "");
          if (f.type === "money") v = Number(v || 0) / 100;
          if (f.type === "datetime-local") v = localInput(v, zone);
          if (f.type === "boolean") v = Boolean(v);
          return [f.key, v];
        }),
      ),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  const change = (k, v) => setValue((s) => ({ ...s, [k]: v }));
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const out = {};
      for (const f of fields) {
        const v = value[f.key];
        out[f.key] =
          f.type === "money"
            ? Math.round(Number(v) * 100)
            : f.type === "number"
              ? Number(v)
              : f.type === "select" && f.numeric
                ? Number(v)
                : v;
      }
      await onSave(out);
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={save}>
        <ErrorBox error={error} />
        <div className="form-grid">
          {fields.map((f) => (
            <Field key={f.key} label={f.title || label(f.key)} hint={f.hint}>
              {f.type === "boolean" ? (
                <input
                  type="checkbox"
                  checked={value[f.key]}
                  onChange={(e) => change(f.key, e.target.checked)}
                />
              ) : f.type === "select" ? (
                <select
                  required={f.required !== false}
                  value={value[f.key]}
                  onChange={(e) => change(f.key, e.target.value)}
                >
                  <option value="">Choose…</option>
                  {(f.options || []).map((o) => (
                    <option
                      key={typeof o === "object" ? o.value : o}
                      value={typeof o === "object" ? o.value : o}
                    >
                      {typeof o === "object" ? o.label : label(o)}
                    </option>
                  ))}
                </select>
              ) : f.type === "multiselect" ? (
                <select
                  multiple
                  value={value[f.key] || []}
                  onChange={(e) =>
                    change(
                      f.key,
                      [...e.target.selectedOptions].map((o) => Number(o.value)),
                    )
                  }
                >
                  {(f.options || []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === "textarea" ? (
                <textarea
                  rows={3}
                  maxLength={f.max || 1000}
                  value={value[f.key]}
                  onChange={(e) => change(f.key, e.target.value)}
                  required={f.required !== false}
                />
              ) : f.type === "image" ? (
                <>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={async (e) => {
                      if (!e.target.files?.[0]) return;
                      setBusy(true);
                      try {
                        const form = new FormData();
                        form.append("image", e.target.files[0]);
                        const result = await api("/uploads", {
                          method: "POST",
                          branch,
                          body: form,
                        });
                        change(f.key, result.url);
                      } catch (e) {
                        setError(e);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                  {value[f.key] && (
                    <>
                      <img
                        className="upload-preview"
                        src={value[f.key]}
                        alt="Menu item preview"
                      />
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => change(f.key, "")}
                      >
                        Remove image
                      </button>
                    </>
                  )}
                </>
              ) : (
                <input
                  type={f.type === "money" ? "number" : f.type || "text"}
                  value={value[f.key]}
                  min={f.min ?? (f.type === "money" ? 0 : undefined)}
                  max={f.max}
                  step={
                    f.step ??
                    (f.type === "money"
                      ? ".01"
                      : f.type === "number"
                        ? "1"
                        : undefined)
                  }
                  required={f.required !== false}
                  autoComplete={
                    f.type === "password" ? "new-password" : undefined
                  }
                  onChange={(e) => change(f.key, e.target.value)}
                  readOnly={f.readOnly}
                />
              )}
            </Field>
          ))}
        </div>
        <div className="form-footer">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}
export function Metric({ title, value, note, icon: Icon }) {
  return (
    <div className="metric">
      <div>
        <span>{title}</span>
        {Icon && <Icon size={18} />}
      </div>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
