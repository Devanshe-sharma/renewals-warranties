import React from "react";

// Form pieces on the Brisk Olive norm, for the older forms that style their
// inputs inline (NewForm, UpdateForm, the renewal Edit page).

export const normInput = (error, extra = {}) => ({
  border: `1px solid ${error ? "var(--danger)" : "var(--border)"}`,
  borderRadius: 6,
  padding: "7px 10px",
  minHeight: 34,
  fontSize: 14,
  color: "var(--ink)",
  background: "var(--surface)",
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
  fontFamily: "inherit",
  ...extra,
});

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b7262' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`;

export const normSelect = (error) => ({
  ...normInput(error),
  cursor: "pointer",
  appearance: "none",
  backgroundImage: CHEVRON,
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 10px center",
  paddingRight: 32,
});

export const normReadOnly = (extra = {}) =>
  normInput(false, { background: "var(--page-bg)", color: "var(--ink-muted)", ...extra });

// A titled group of fields, divided from the one above it.
export function FormSection({ title, children }) {
  return (
    <section style={{ borderTop: "1px solid var(--divider)", paddingTop: 20 }}>
      <h3 className="bo-sec">{title}</h3>
      {children}
    </section>
  );
}

export function FormField({ label, error, required, children }) {
  return (
    <div className="bo-field" style={{ minWidth: 0 }}>
      <label>{label}{required && <span className="req">*</span>}</label>
      {children}
      {error && <span className="bo-err" style={{ fontSize: 12 }}>{error}</span>}
    </div>
  );
}

// Reminder dates preview: [{ label, date }] already formatted.
export function ReminderPreview({ items }) {
  return (
    <div className="bo-stats" style={{ marginTop: 16, gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map(({ label, date }, i) => (
        <div key={label} className="bo-stat" style={{ borderBottom: 0, borderRight: i === items.length - 1 ? 0 : undefined }}>
          <span><b>{date || "—"}</b>{label}</span>
        </div>
      ))}
    </div>
  );
}
