import React from "react";

// Shared list-page controls, so every page's summary cards, search bar and
// filters look and behave the same. Layout/responsiveness comes from the
// rw-* classes in src/responsive.css.
//
// Typical page:
//   <StatCards cards={[...]} active={statusF} onSelect={setStatusF} />
//   <FilterBar onClear={reset} showClear={anyFilterSet}>
//     <SearchInput value={search} onChange={setSearch} placeholder="Search…" />
//     <FilterSelect value={catF} onChange={setCatF} allLabel="All Categories" options={cats} />
//     <DateRangeFilter from={from} to={to} onChange={(f, t) => {...}} />
//   </FilterBar>
//   <ResultCount shown={rows.length} total={all.length} />

const BLUE = "#2563EB";

// ── Summary cards ────────────────────────────────────────
// Keep it to the 4–5 cards that matter (a compact single row); `sub` is shown
// as a hover tooltip, not as text, to keep cards short.
// cards: [{ key, label, value, accent?, sub? }]. When onSelect is given the
// cards act as quick filters: clicking one calls onSelect(key), clicking the
// active one again calls onSelect(resetKey). A card with key === resetKey
// (e.g. "Total") always resets.
export function StatCards({ cards, active, onSelect, resetKey = "all" }) {
  return (
    <div className="rw-cards">
      {cards.map((c) => {
        const clickable = !!onSelect;
        const isActive = clickable && active === c.key && c.key !== resetKey;
        return (
          <button
            key={c.key}
            type="button"
            disabled={!clickable}
            onClick={() => clickable && onSelect(isActive ? resetKey : c.key)}
            title={clickable ? (isActive ? "Click to clear this filter" : `Show only: ${c.label}`) : undefined}
            style={{
              textAlign: "left",
              background: isActive ? "#EFF6FF" : "#fff",
              border: isActive ? `1.5px solid ${c.accent || BLUE}` : "1.5px solid transparent",
              borderLeft: `4px solid ${c.accent || BLUE}`,
              borderRadius: 10,
              padding: "10px 14px",
              boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
              cursor: clickable ? "pointer" : "default",
              fontFamily: "inherit",
              minWidth: 0,
              color: "inherit",
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 800, color: "#111", lineHeight: 1 }}>{c.value}</div>
            <div
              title={c.sub || c.label}
              style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginTop: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {c.label}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ── Filter bar container ─────────────────────────────────
export function FilterBar({ children, onClear, showClear }) {
  return (
    <div className="rw-filters">
      {children}
      {showClear && onClear && (
        <button type="button" onClick={onClear} style={clearBtnStyle}>
          Clear filters
        </button>
      )}
    </div>
  );
}

// ── Search input with a clear (×) button ─────────────────
export function SearchInput({ value, onChange, placeholder = "Search…" }) {
  return (
    <div className="rw-search" style={{ position: "relative", minWidth: 200 }}>
      <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#9CA3AF", fontSize: 14, pointerEvents: "none" }}>
        🔍
      </span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{ ...fieldStyle, width: "100%", paddingLeft: 36, paddingRight: value ? 32 : 14 }}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", border: "none", background: "none", color: "#9CA3AF", fontSize: 18, cursor: "pointer", lineHeight: 1 }}
        >
          ×
        </button>
      )}
    </div>
  );
}

// ── Dropdown filter ──────────────────────────────────────
// options: array of strings, or [{ value, label }]. Adds an "all" option
// (value "all") at the top labelled allLabel.
export function FilterSelect({ value, onChange, options, allLabel = "All" }) {
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={{ ...fieldStyle, cursor: "pointer" }}>
      <option value="all">{allLabel}</option>
      {opts.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

// ── From / to date filter ("YYYY-MM-DD" strings, "" = open) ─
export function DateRangeFilter({ from, to, onChange, label = "Date" }) {
  return (
    <div className="rw-date-range" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: "#6B7280" }}>{label}</span>
      <input type="date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} style={{ ...fieldStyle, padding: "7px 10px" }} aria-label={`${label} from`} />
      <span style={{ fontSize: 12, color: "#9CA3AF" }}>to</span>
      <input type="date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} style={{ ...fieldStyle, padding: "7px 10px" }} aria-label={`${label} to`} />
    </div>
  );
}

// ── "Showing 12 of 40" ───────────────────────────────────
export function ResultCount({ shown, total, noun = "records" }) {
  return (
    <div style={{ fontSize: 12, color: "#6B7280", margin: "0 0 8px 2px" }}>
      {shown === total ? `${total} ${noun}` : `Showing ${shown} of ${total} ${noun}`}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────

// True when any of the given values (fields of a row) contains the query,
// case-insensitively. Empty query matches everything.
export function matchesSearch(query, ...values) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => String(v ?? "").toLowerCase().includes(q));
}

// True when date d falls within [from, to] ("YYYY-MM-DD", either may be "").
// Rows with no date only match when no range is set.
export function inDateRange(d, from, to) {
  if (!from && !to) return true;
  if (!d) return false;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return false;
  if (from && t < new Date(`${from}T00:00:00`)) return false;
  if (to && t > new Date(`${to}T23:59:59.999`)) return false;
  return true;
}

// Sorted unique non-empty values of `key` across rows — for filter options.
export function uniqueValues(rows, key) {
  return [...new Set(rows.map((r) => (typeof key === "function" ? key(r) : r[key])).filter(Boolean))].sort((a, b) =>
    String(a).localeCompare(String(b))
  );
}

const fieldStyle = {
  border: "1.5px solid #E5E7EB",
  borderRadius: 8,
  padding: "8px 14px",
  fontSize: 14,
  color: "#374151",
  fontFamily: "inherit",
  background: "#fff",
  outline: "none",
  minWidth: 0,
  boxSizing: "border-box",
};

const clearBtnStyle = {
  border: "none",
  background: "#F3F4F6",
  borderRadius: 8,
  padding: "8px 14px",
  fontSize: 13,
  color: "#6B7280",
  cursor: "pointer",
  fontWeight: 600,
  fontFamily: "inherit",
};
