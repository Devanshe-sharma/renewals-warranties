import React, { useState, useEffect, useCallback } from "react";
import Navbar, { NavbarButton } from "../components/navbar";
import UpdateForm from "./updateform";
import {
  StatCards, FilterBar, SearchInput, FilterSelect, DateRangeFilter, ResultCount,
  matchesSearch, inDateRange, uniqueValues,
} from "../components/ListControls";

const API  = process.env.REACT_APP_API_URL;
const LIME = "#1976d2";

const DEFAULT_STATUS_RULES = {
  color_done: "#D1FAE5",
  color_done_delayed: "#FEF9C3",
  color_overdue: "#FEE2E2",
  color_not_yet_due: "#F9FAFB",
  text_done: "#065F46",
  text_done_delayed: "#854D0E",
  text_overdue: "#991B1B",
  text_not_yet_due: "#6B7280",
};

const STATUS_META = {
  done:         { label: "Done",         colorKey: "color_done",         textKey: "text_done" },
  done_delayed: { label: "Done Delayed", colorKey: "color_done_delayed", textKey: "text_done_delayed" },
  overdue:      { label: "Overdue",      colorKey: "color_overdue",      textKey: "text_overdue" },
  not_yet_due:  { label: "Not Yet Due",  colorKey: "color_not_yet_due",  textKey: "text_not_yet_due" },
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

const fmtCurrency = (n) =>
  n != null && n !== "" ? `₹ ${Number(n).toLocaleString("en-IN")}` : "—";

// The DB stores "Renew" / "Discontinue"; older records used "Yes" / "No".
const isRenewed      = (event) => event.renewal_required === "Yes" || event.renewal_required === "Renew";
const isDiscontinued = (event) => event.renewal_required === "No"  || event.renewal_required === "Discontinue";

function computeEventStatus(event) {
  if (isRenewed(event)) {
    const renewedOn = event.new_renewal_date || event.createdAt;
    const deadline = event.prev_expiry_date;

    if (renewedOn && deadline) {
      const renewedDate = new Date(renewedOn);
      const deadlineDate = new Date(deadline);
      renewedDate.setHours(0, 0, 0, 0);
      deadlineDate.setHours(0, 0, 0, 0);
      return renewedDate > deadlineDate ? "done_delayed" : "done";
    }

    return "done";
  }

  if (isDiscontinued(event)) return "overdue";

  return "not_yet_due";
}

function StatusRuleBadge({ event, rules }) {
  const status = computeEventStatus(event);
  const meta = STATUS_META[status] || STATUS_META.not_yet_due;
  const bg = rules?.[meta.colorKey] || DEFAULT_STATUS_RULES[meta.colorKey];
  const text = rules?.[meta.textKey] || DEFAULT_STATUS_RULES[meta.textKey];

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, background: bg, color: text, padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: text, flexShrink: 0 }} />
      {meta.label}
    </span>
  );
}

function TH({ children, className }) {
  return (
    <th className={className} style={{ padding: "11px 16px", fontSize: 11, fontWeight: 700, color: "#6B7280", textAlign: "left", letterSpacing: 0.6, textTransform: "uppercase", borderBottom: "1px solid #F3F4F6", whiteSpace: "nowrap" }}>
      {children}
    </th>
  );
}

// ── Map archived renewal DB → frontend ───────────────────
const mapArchived = (r) => ({
  id:          r.item_id,
  itemName:    r.item_name     || "",
  category:    r.category      || "",
  subcategory: r.subcategory   || "",
  vendor:      r.vendor        || "",
  empName:     r.emp_name      || "",
  department:  r.department    || "",
  startDate:   r.start_date    ? r.start_date.split("T")[0]  : "",
  endDate:     r.end_date      ? r.end_date.split("T")[0]    : "",
  frequency:   r.frequency     || "",
  closedAt:    r.closed_at     || null,
  remarks:     r.remarks       || "",
});

// ── Event detail side drawer ──────────────────────────────
function EventDrawer({ event, onClose, statusRules }) {
  if (!event) return null;

  const Row = ({ label, value }) => (
    <div style={{ display: "flex", padding: "9px 0", borderBottom: "1px solid #F9FAFB" }}>
      <span style={{ flex: "0 0 40%", maxWidth: 180, paddingRight: 8, fontSize: 12, color: "#9CA3AF", fontWeight: 600 }}>{label}</span>
      <span style={{ fontSize: 13, color: "#111", fontWeight: 500, wordBreak: "break-word", minWidth: 0 }}>{value || "—"}</span>
    </div>
  );

  return (
  <div
    onClick={onClose}
    style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0,0,0,0.5)",
      backdropFilter: "blur(6px)",
      WebkitBackdropFilter: "blur(6px)",
      zIndex: 99999,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px 16px",
    }}
  >
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        background: "#fff",
        borderRadius: 16,
        width: "100%",
        maxWidth: 860,
        maxHeight: "90vh",
        overflowY: "auto",
        boxShadow: "0 24px 64px rgba(0,0,0,0.25)",
      }}
    >
      {/* Header */}
      <div
        style={{
          background: LIME,
          borderRadius: "16px 16px 0 0",
          padding: "16px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#fff" }}>
            {event.event_id}
          </div>
          <div style={{ fontSize: 12, color: "#dbeafe", marginTop: 2 }}>
            {event.item_name}
          </div>
        </div>

        <button
          onClick={onClose}
          style={{
            background: "rgba(255,255,255,0.2)",
            border: "none",
            borderRadius: 8,
            width: 32,
            height: 32,
            cursor: "pointer",
            fontSize: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff",
          }}
        >
          ✕
        </button>
      </div>

      {/* Body */}
      <div style={{ padding: 24 }}>
        <DrawerSection title="Item Information">
          <Row label="Event ID"         value={event.event_id} />
          <Row label="Item ID"          value={event.item_id} />
          <Row label="Item Name"        value={event.item_name} />
          <Row label="Category"         value={event.category} />
          <Row label="Sub-Category"     value={event.subcategory} />
          <Row label="Status"           value={<StatusRuleBadge event={event} rules={statusRules} />} />
        </DrawerSection>

        <DrawerSection title="Dates" style={{ marginTop: 16 }}>
          <Row label="Prev Start Date"  value={fmtDate(event.prev_start_date)} />
          <Row label="Prev Expiry Date" value={fmtDate(event.prev_expiry_date)} />
          <Row label="New Renewal Date" value={fmtDate(event.new_renewal_date)} />
          <Row label="Frequency"        value={event.frequency} />
          <Row label="New Expiry Date"  value={fmtDate(event.new_expiry_date)} />
          <Row label="Next Due Date"    value={fmtDate(event.next_due_date)} />
        </DrawerSection>

        {isRenewed(event) && (
          <DrawerSection title="Payment Details" style={{ marginTop: 16 }}>
            <Row label="Amount"        value={fmtCurrency(event.renewal_amount)} />
            <Row label="Payment Mode"  value={event.payment_mode} />
            <Row label="Card Holder"   value={event.card_holder} />
            <Row label="Invoice / Ref" value={event.invoice_ref} />
            <Row label="Renewed By"    value={event.renewed_by} />
            <Row
              label="Proof Link"
              value={
                event.proof_link ? (
                  <a
                    href={event.proof_link}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "#059669" }}
                  >
                    {event.proof_link}
                  </a>
                ) : "—"
              }
            />
          </DrawerSection>
        )}

        <DrawerSection title="Additional" style={{ marginTop: 16 }}>
          <Row label="Remarks" value={event.remarks} />
          <Row label="Email Sent" value={event.email_sent} />
          {event.category === "Warranty" && (
            <>
              <Row label="User" value={event.user_person} />
              <Row label="User Department" value={event.user_department} />
            </>
          )}
          <Row label="Recorded On" value={event.createdAt ? fmtDate(event.createdAt) : "—"} />
        </DrawerSection>
      </div>
    </div>
  </div>
);
}

function DrawerSection({ title, children, style: s }) {
  return (
    <div style={{ border: "1px solid #F3F4F6", borderRadius: 10, overflow: "hidden", ...s }}>
      <div style={{ background: "#F9FAFB", padding: "8px 14px", fontSize: 11, fontWeight: 700, color: "#374151", letterSpacing: 0.5, textTransform: "uppercase", borderBottom: "1px solid #F3F4F6" }}>{title}</div>
      <div style={{ padding: "4px 14px" }}>{children}</div>
    </div>
  );
}

// ────────────────────────────────────────────────────────
// RENEWAL EVENTS PAGE
// ────────────────────────────────────────────────────────
export default function RenewalEventsPage({ onRecord, onBack }) {
  const [events,     setEvents]     = useState([]);
  const [archived,   setArchived]   = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [archLoad,   setArchLoad]   = useState(true);
  const [tab,        setTab]        = useState("events");
  const [search,     setSearch]     = useState("");
  const [statusF,   setStatusF]   = useState("all");
  const [catF,       setCatF]       = useState("all");
  const [employeeF,  setEmployeeF]  = useState("all");
  const [renewerF,   setRenewerF]   = useState("all");
  const [deptF,      setDeptF]      = useState("all");
  const [dateFrom,   setDateFrom]   = useState("");
  const [dateTo,     setDateTo]     = useState("");
  const [selected,   setSelected]   = useState(null);
  const [statusRules, setStatusRules] = useState(DEFAULT_STATUS_RULES);
  const [showUpdateForm, setShowUpdateForm] = useState(false);

  // ── Fetch events ──────────────────────────────────────
  const fetchEvents = useCallback(async () => {
    try {
      setLoading(true);
      const res  = await fetch(`${API}/api/renewal-events`);
      const data = await res.json();
      if (data.success) setEvents(data.data);
    } catch (err) {
      console.error("Failed to fetch renewal events:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  // ── Fetch archived renewals ───────────────────────────
  const fetchArchived = useCallback(async () => {
    try {
      setArchLoad(true);
      const res  = await fetch(`${API}/api/renewals/archived/list`);
      const data = await res.json();
      if (data.success) setArchived(data.data.map(mapArchived));
    } catch (err) {
      console.error("Failed to fetch archived:", err);
    } finally {
      setArchLoad(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
    fetchArchived();
  }, [fetchEvents, fetchArchived]);

  useEffect(() => {
    fetch(`${API}/api/status-rules`)
      .then((res) => res.ok ? res.json() : Promise.reject(new Error(`Status rules API returned ${res.status}`)))
      .then((data) => {
        if (data.success) setStatusRules(data.data);
      })
      .catch((err) => console.error("Failed to fetch status rules:", err));
  }, []);

  // ── Stats ─────────────────────────────────────────────
  const cats         = tab === "events" ? uniqueValues(events, "category") : uniqueValues(archived, "category");
  const users        = uniqueValues(events, "user_person");
  const renewers     = uniqueValues(events, "renewed_by");
  const archiveDepts = uniqueValues(archived, "department");

  // Status counts for events
  const statusCounts = events.reduce((acc, e) => {
    const status = computeEventStatus(e);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  // The "event date" used by the date filter: when it was renewed, falling
  // back to when the event was recorded (discontinued events have no renewal date).
  const eventDate = (e) => e.new_renewal_date || e.createdAt;

  // ── Filter events ─────────────────────────────────────
  const visibleEvents = events.filter((e) =>
    matchesSearch(search, e.item_name, e.event_id, e.item_id, e.user_person, e.renewed_by, e.category, e.subcategory, e.invoice_ref) &&
    (statusF   === "all" || computeEventStatus(e) === statusF) &&
    (catF      === "all" || e.category === catF) &&
    (employeeF === "all" || (e.user_person || "") === employeeF) &&
    (renewerF  === "all" || (e.renewed_by || "") === renewerF) &&
    inDateRange(eventDate(e), dateFrom, dateTo)
  );

  // ── Filter archived ───────────────────────────────────
  const visibleArchived = archived.filter((r) =>
    matchesSearch(search, r.itemName, r.id, r.vendor, r.department, r.empName, r.category, r.subcategory) &&
    (catF  === "all" || r.category === catF) &&
    (deptF === "all" || r.department === deptF) &&
    inDateRange(r.closedAt, dateFrom, dateTo)
  );

  const resetFilters = () => {
    setSearch(""); setStatusF("all"); setCatF("all"); setEmployeeF("all");
    setRenewerF("all"); setDeptF("all"); setDateFrom(""); setDateTo("");
  };
  const anyFilterSet =
    !!search || statusF !== "all" || catF !== "all" || employeeF !== "all" ||
    renewerF !== "all" || deptF !== "all" || !!dateFrom || !!dateTo;

  // Summary cards double as quick status filters (events tab).
  const statCards = [
    { key: "all",          label: "Total Events", value: events.length,                  accent: LIME },
    { key: "done",         label: "Done",         value: statusCounts.done         || 0, accent: "#22C55E", sub: "Renewed on time" },
    { key: "done_delayed", label: "Done Delayed", value: statusCounts.done_delayed || 0, accent: "#F59E0B", sub: "Renewed after expiry" },
    { key: "overdue",      label: "Overdue",      value: statusCounts.overdue      || 0, accent: "#EF4444", sub: "Discontinued / not renewed" },
    { key: "not_yet_due",  label: "Not Yet Due",  value: statusCounts.not_yet_due  || 0, accent: "#9CA3AF", sub: "No decision recorded" },
  ];
  const selectCard = (key) => {
    if (key === "archived") {
      if (tab !== "archive") { resetFilters(); setTab("archive"); }
      return;
    }
    if (tab !== "events") { resetFilters(); setTab("events"); }
    setStatusF(key);
  };

  // ── Tab switcher ──────────────────────────────────────
  const TabBtn = ({ tKey, label }) => (
    <button
      onClick={() => { setTab(tKey); resetFilters(); }}
      style={{
        padding: "12px 20px", border: "none", background: "transparent",
        fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
        color: tab === tKey ? "#111" : "#9CA3AF",
        borderBottom: tab === tKey ? `3px solid ${LIME}` : "3px solid transparent",
        marginBottom: "-2px",
      }}
    >
      {label}
    </button>
  );

  if (loading && archLoad) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "60vh", flexDirection: "column", gap: 16 }}>
        <div style={{ width: 36, height: 36, border: "3px solid #E5E7EB", borderTop: `3px solid ${LIME}`, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
        <span style={{ color: "#9CA3AF", fontSize: 14 }}>Loading…</span>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div style={{ paddingTop: 56 }}>
      {/* ── Navbar ── */}
      <Navbar
        title="Renewal Events"
        subtitle="All recorded renewal events across items"
        breadcrumb={[{ label: "Dashboard", onClick: onBack }, { label: "Renewal Events" }]}
        
      />

      {/* ── Stats ── */}
      <StatCards cards={statCards} active={tab === "archive" ? "archived" : statusF} onSelect={selectCard} />

      {/* ── Tabs ── */}
      <div style={{ display: "flex", flexWrap: "wrap", marginBottom: 16, borderBottom: "2px solid #F3F4F6" }}>
        <TabBtn tKey="events"  label={`📋 Renewal Events (${events.length})`}   />
        <TabBtn tKey="archive" label={`📦 Archive (${archived.length})`}         />
      </div>

      {/* ── Filters ── */}
      <FilterBar onClear={resetFilters} showClear={anyFilterSet}>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={tab === "events" ? "Search item, event ID, user, renewed by…" : "Search item, ID, vendor, department…"}
        />
        <FilterSelect value={catF} onChange={setCatF} allLabel="All Categories" options={cats} />
        {tab === "events" ? (
          <>
            <FilterSelect
              value={statusF}
              onChange={setStatusF}
              allLabel="All Status"
              options={Object.entries(STATUS_META).map(([value, m]) => ({ value, label: m.label }))}
            />
            <FilterSelect value={employeeF} onChange={setEmployeeF} allLabel="All Users" options={users} />
            <FilterSelect value={renewerF} onChange={setRenewerF} allLabel="All Renewers" options={renewers} />
            <DateRangeFilter label="Renewed" from={dateFrom} to={dateTo} onChange={(f, t) => { setDateFrom(f); setDateTo(t); }} />
          </>
        ) : (
          <>
            <FilterSelect value={deptF} onChange={setDeptF} allLabel="All Departments" options={archiveDepts} />
            <DateRangeFilter label="Closed" from={dateFrom} to={dateTo} onChange={(f, t) => { setDateFrom(f); setDateTo(t); }} />
          </>
        )}
      </FilterBar>

      {tab === "events"
        ? <ResultCount shown={visibleEvents.length} total={events.length} noun="events" />
        : !archLoad && <ResultCount shown={visibleArchived.length} total={archived.length} noun="archived items" />}

      {/* ── Events Table ── */}
      {tab === "events" && (
        <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 3px rgba(0,0,0,0.06)", overflow: "hidden" }}>
          <div className="rw-table-wrap">
            {/* Event ID and Recorded On hide on laptops, Category and Prev
                Expiry on tablets; on phones each row becomes a card. */}
            <table className="rw-stack-table" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: "#F9FAFB" }}>
                  <TH className="rw-col-lg">Event ID</TH><TH>Item Name</TH><TH className="rw-col-md">Category</TH>
                  <TH className="rw-col-md">Prev Expiry</TH><TH>New Renewal Date</TH>
                  <TH>New Expiry</TH><TH>Amount</TH><TH>User</TH><TH>Status</TH><TH className="rw-col-lg">Recorded On</TH>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.map((ev) => (
                  <tr key={ev._id} onClick={() => setSelected(ev)}
                    style={{ borderBottom: "1px solid #F9FAFB", cursor: "pointer", transition: "background 0.1s" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "#FAFAFA")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td className="rw-col-lg" data-label="Event ID" style={{ padding: "13px 16px", fontSize: 12, color: "#9CA3AF", fontFamily: "monospace" }}>{ev.event_id}</td>
                    <td data-label="Item" style={{ padding: "13px 16px" }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14, color: "#111" }}>{ev.item_name}</div>
                        <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>{ev.item_id}</div>
                      </div>
                    </td>
                    <td className="rw-col-md" data-label="Category" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>
                      <div>
                        <div>{ev.category}</div>
                        {ev.subcategory && <div style={{ fontSize: 11, color: "#9CA3AF" }}>{ev.subcategory}</div>}
                      </div>
                    </td>
                    <td className="rw-col-md" data-label="Prev Expiry" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{fmtDate(ev.prev_expiry_date)}</td>
                    <td data-label="New Renewal Date" style={{ padding: "13px 16px", fontSize: 13, color: ev.new_renewal_date ? "#374151" : "#D1D5DB" }}>{fmtDate(ev.new_renewal_date)}</td>
                    <td data-label="New Expiry" style={{ padding: "13px 16px", fontSize: 13, color: ev.new_expiry_date ? "#059669" : "#D1D5DB", fontWeight: ev.new_expiry_date ? 600 : 400 }}>{fmtDate(ev.new_expiry_date)}</td>
                    <td data-label="Amount" style={{ padding: "13px 16px", fontSize: 13, color: "#374151", whiteSpace: "nowrap" }}>{fmtCurrency(ev.renewal_amount)}</td>
                    <td data-label="User" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{ev.renewed_by || "—"}</td>
                    <td data-label="Status" style={{ padding: "13px 16px" }}><StatusRuleBadge event={ev} rules={statusRules} /></td>
                    <td className="rw-col-lg" data-label="Recorded On" style={{ padding: "13px 16px", fontSize: 12, color: "#9CA3AF" }}>{fmtDate(ev.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleEvents.length === 0 && (
            <div style={{ padding: "48px 0", textAlign: "center", color: "#9CA3AF", fontSize: 14 }}>
              {events.length === 0 ? "No renewal events recorded yet" : "No events match your filters"}
            </div>
          )}
        </div>
      )}

      {/* ── Archive Table ── */}
      {tab === "archive" && (
        <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 3px rgba(0,0,0,0.06)", overflow: "hidden" }}>
          {archLoad ? (
            <div style={{ padding: "48px 0", textAlign: "center", color: "#9CA3AF", fontSize: 14 }}>Loading archive...</div>
          ) : (
            <>
              <div className="rw-table-wrap">
                {/* Item ID hides on laptops, Department and Frequency on
                    tablets; on phones each row becomes a card. */}
                <table className="rw-stack-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "#F9FAFB" }}>
                      <TH className="rw-col-lg">Item ID</TH><TH>Item Name</TH><TH>Category</TH>
                      <TH>Vendor</TH><TH className="rw-col-md">Department</TH><TH className="rw-col-md">Frequency</TH>
                      <TH>Last End Date</TH><TH>Closed On</TH>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleArchived.map((r) => (
                      <tr key={r.id}
                        style={{ borderBottom: "1px solid #F9FAFB", transition: "background 0.1s" }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#FAFAFA")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        <td className="rw-col-lg" data-label="Item ID" style={{ padding: "13px 16px", fontSize: 12, color: "#9CA3AF", fontFamily: "monospace" }}>{r.id}</td>
                        <td data-label="Item" style={{ padding: "13px 16px" }}>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 14, color: "#111" }}>{r.itemName}</div>
                            {r.subcategory && <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>{r.subcategory}</div>}
                          </div>
                        </td>
                        <td data-label="Category" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{r.category}</td>
                        <td data-label="Vendor" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{r.vendor || "—"}</td>
                        <td className="rw-col-md" data-label="Department" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{r.department || "—"}</td>
                        <td className="rw-col-md" data-label="Frequency" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{r.frequency || "—"}</td>
                        <td data-label="Last End Date" style={{ padding: "13px 16px", fontSize: 13, color: "#374151" }}>{fmtDate(r.endDate)}</td>
                        <td data-label="Closed On" style={{ padding: "13px 16px" }}>
                          <span style={{ background: "#F3F4F6", color: "#6B7280", padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 600 }}>
                            📦 {fmtDate(r.closedAt)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {visibleArchived.length === 0 && (
                <div style={{ padding: "48px 0", textAlign: "center", color: "#9CA3AF", fontSize: 14 }}>
                  {archived.length === 0 ? "No archived renewals yet" : "No archived items match your filters"}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── Event detail drawer ── */}
      {selected && (
        <EventDrawer event={selected} statusRules={statusRules} onClose={() => setSelected(null)} />
      )}
      {showUpdateForm && (
        <UpdateForm
          onSave={() => {
            setShowUpdateForm(false);
            fetchEvents();
            fetchArchived();
          }}
          onCancel={() => setShowUpdateForm(false)}
        />
      )}
    </div>
  );
   
}

