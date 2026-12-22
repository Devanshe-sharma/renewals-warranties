import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Navbar, { NavbarButton } from "../../components/navbar";
import Modal from "../../components/Modal";
import { UserContext } from "../../context/UserContext";
import { API, travelApi, errorMessage, fmtDate, fmtDateTime, fmtDue, modeText } from "./travelStore";
import {
  StatCards, FilterBar, SearchInput, FilterSelect, DateRangeFilter, ResultCount,
  matchesSearch, inDateRange, uniqueValues,
} from "../../components/ListControls";

// Requests from before per-mode notice rules (Dec 2026) were all 1 month.
const ruleText = (t) => t.noticeRule || "1 month before departure";

const STATUSES = ["Pending Manager Approval", "Rejected by Manager", "Pending Admin Booking", "Booked", "Cancelled by Admin"];

// Summary cards double as quick filters (combined with the dropdowns below).
const QUICK_FILTERS = {
  all: () => true,
  pendingMgr: (t) => t.status === "Pending Manager Approval",
  pendingAdm: (t) => t.status === "Pending Admin Booking",
  overdueAdm: (t) => t.status === "Pending Admin Booking" && t.adminDelayDays > 0,
  booked: (t) => t.status === "Booked",
  closed: (t) => t.status === "Rejected by Manager" || t.status === "Cancelled by Admin",
  late: (t) => t.employeeScore < 0,
  escalated: (t) => !!(t.managerEscalatedAt || t.adminEscalatedAt),
};

const money = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");

const STATUS_COLORS = {
  good: { background: "#DCFCE7", color: "#166534" },
  bad: { background: "#FEE2E2", color: "#991B1B" },
  pending: { background: "#FEF3C7", color: "#92400E" },
  info: { background: "#DBEAFE", color: "#1E40AF" },
};
const statusKind = (s) =>
  s === "Booked" ? "good" : s?.startsWith("Rejected") || s?.startsWith("Cancelled") ? "bad" : s === "Pending Manager Approval" ? "pending" : "info";

function Badge({ children, kind }) {
  return (
    <span style={{ ...STATUS_COLORS[kind], display: "inline-block", borderRadius: 99, padding: "3px 10px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

const Score = ({ value }) =>
  value < 0 ? <b style={{ color: "#b91c1c" }}>{value}</b> : <span style={{ color: "#6b7280" }}>0</span>;

const s = {
  tabs: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14, borderBottom: "1px solid #e5e7eb" },
  tab: (active) => ({
    border: 0, background: "none", padding: "10px 14px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
    color: active ? "#1976d2" : "#4b5563", borderBottom: `2px solid ${active ? "#1976d2" : "transparent"}`, marginBottom: -1,
  }),
  count: { marginLeft: 6, background: "#ef4444", color: "#fff", borderRadius: 99, padding: "1px 7px", fontSize: 11 },
  panel: { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 14, padding: "clamp(12px, 3vw, 20px)", boxShadow: "0 4px 16px rgba(0,0,0,0.04)" },
  input: { flex: 1, minWidth: 0, border: "1px solid #d1d5db", borderRadius: 8, padding: "9px 11px", fontSize: 14, fontFamily: "inherit", background: "#fff", outline: "none", width: "100%", boxSizing: "border-box" },
  tableWrap: { overflowX: "auto", border: "1px solid #e5e7eb", borderRadius: 10 },
  // No inline min-width: it would beat the stacked-table reset on phones. The
  // wide-screen min-width lives in the <style> block (.travel-table).
  table: { width: "100%", borderCollapse: "collapse" },
  th: { textAlign: "left", padding: "10px 12px", background: "#f9fafb", color: "#4b5563", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" },
  td: { padding: "10px 12px", fontSize: 13, color: "#1f2937", borderBottom: "1px solid #f3f4f6", verticalAlign: "top" },
  sub: { fontSize: 11, color: "#6b7280", marginTop: 2 },
  empty: { padding: 32, textAlign: "center", color: "#6b7280" },
  error: { background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 12px", marginBottom: 12, fontSize: 13 },
  btn: (bg, color = "#fff") => ({ background: bg, color, border: 0, borderRadius: 6, padding: "6px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }),
  label: { fontSize: 12, fontWeight: 700, color: "#374151", display: "block", margin: "12px 0 5px" },
};

const TAB_LABELS = {
  mine: "My Requests",
  approvals: "Pending My Approval",
  admin: "Admin Booking Queue",
  all: "All Requests",
  scores: "Scores",
};

export default function TravelManagementPage({ onNew }) {
  const { token } = useContext(UserContext);
  const [params, setParams] = useSearchParams();
  const tab = TAB_LABELS[params.get("tab")] ? params.get("tab") : "mine";
  const setTab = (t) => setParams({ tab: t });

  const [rows, setRows] = useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [quick, setQuick] = useState("all"); // key of QUICK_FILTERS
  const [managerF, setManagerF] = useState("all");
  const [deptF, setDeptF] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [pendingCounts, setPendingCounts] = useState({ approvals: 0, admin: 0 });
  // Has anyone ever picked me as their approving manager? Only then do I
  // get the "Pending My Approval" tab.
  const [isApprover, setIsApprover] = useState(false);
  const [scores, setScores] = useState(null);
  const [action, setAction] = useState(null); // { kind: 'manager'|'admin', trip }
  const [detail, setDetail] = useState(null); // trip shown in the details popup

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    if (tab === "scores") {
      const r = await travelApi(token, "/scores");
      if (r.ok) setScores(r.data.data);
      else setError(errorMessage(r, "Could not load scores"));
    } else {
      const r = await travelApi(token, `/requests?tab=${tab}`);
      if (r.ok) {
        setRows(r.data.data);
        setIsAdmin(r.data.isAdmin);
      } else setError(errorMessage(r, "Could not load travel requests"));
    }
    // Badge counts for the action tabs.
    const [a, b] = await Promise.all([travelApi(token, "/requests?tab=approvals"), travelApi(token, "/requests?tab=admin")]);
    if (a.ok) {
      setIsAdmin(a.data.isAdmin);
      setIsApprover(a.data.data.length > 0);
    }
    setPendingCounts({
      approvals: a.ok ? a.data.data.filter((t) => t.status === "Pending Manager Approval").length : 0,
      admin: b.ok ? b.data.data.filter((t) => t.status === "Pending Admin Booking").length : 0,
    });
    setLoading(false);
  }, [tab, token]);

  useEffect(() => { load(); }, [load]);

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setQuick("all");
    setManagerF("all");
    setDeptF("all");
    setDateFrom("");
    setDateTo("");
  };
  const anyFilter = !!search || status !== "all" || quick !== "all" || managerF !== "all" || deptF !== "all" || !!dateFrom || !!dateTo;

  // Each tab loads a different set of rows, so start each tab unfiltered.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { clearFilters(); }, [tab]);

  const list = useMemo(() => {
    const quickFn = QUICK_FILTERS[quick] || QUICK_FILTERS.all;
    return rows.filter(
      (t) =>
        quickFn(t) &&
        (status === "all" || t.status === status) &&
        (managerF === "all" || t.manager === managerF) &&
        (deptF === "all" || t.dept === deptF) &&
        inDateRange(t.outDate, dateFrom, dateTo) &&
        matchesSearch(search, t.travel_id, t.employee, (t.coTravellers || []).join(" "), t.empid, t.dept, t.from, t.to, t.manager, t.eventName)
    );
  }, [rows, search, status, quick, managerF, deptF, dateFrom, dateTo]);

  const managerOptions = useMemo(() => uniqueValues(rows, "manager"), [rows]);
  const deptOptions = useMemo(() => uniqueValues(rows, "dept"), [rows]);

  const countOf = (key) => rows.filter(QUICK_FILTERS[key]).length;
  const totalEstimate = rows.reduce((a, t) => a + (+t.estimate || 0), 0);
  const statCards = [
    { key: "all", label: "Requests", value: rows.length, accent: "#6B7280", sub: `Est. travel cost ${money(totalEstimate)}` },
    { key: "pendingMgr", label: "Awaiting Manager", value: countOf("pendingMgr"), accent: "#D97706" },
    { key: "pendingAdm", label: "Awaiting Admin Booking", value: countOf("pendingAdm"), accent: "#2563EB" },
    { key: "overdueAdm", label: "Booking Overdue", value: countOf("overdueAdm"), accent: "#DC2626" },
    { key: "booked", label: "Booked", value: countOf("booked"), accent: "#16A34A" },
    // Rejected/Cancelled, Late and Escalated are left off to keep one compact
    // row; rejected/cancelled is still in the Status filter.
  ];

  // Employees see only their own requests (plus approvals, if they're
  // someone's approving manager). Admin and Management see everything.
  const visibleTabs = isAdmin
    ? ["mine", "approvals", "admin", "all", "scores"]
    : ["mine", ...(isApprover ? ["approvals"] : [])];

  // Someone without access landed on a hidden tab (old link) — back to theirs.
  useEffect(() => {
    if (!loading && !visibleTabs.includes(tab)) setTab("mine");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, isAdmin, isApprover, tab]);

  return (
    <div style={{ paddingTop: 56 }}>
      <Navbar
        title="Travel Management"
        subtitle="Travel requests, approvals and bookings"
        breadcrumb={[{ label: "Travel Management" }]}
        actions={<NavbarButton onClick={onNew} icon="+" label="New Travel Request" />}
      />

      <div className="rw-page">
        <div style={s.tabs}>
          {visibleTabs.map((t) => (
            <button key={t} style={s.tab(tab === t)} onClick={() => setTab(t)}>
              {TAB_LABELS[t]}
              {t === "approvals" && pendingCounts.approvals > 0 && <span style={s.count}>{pendingCounts.approvals}</span>}
              {t === "admin" && pendingCounts.admin > 0 && <span style={s.count}>{pendingCounts.admin}</span>}
            </button>
          ))}
        </div>

        {error && <div style={s.error}>{error}</div>}

        {tab === "scores" ? (
          <ScoresView scores={scores} loading={loading} />
        ) : (
          <>
            <StatCards cards={statCards} active={quick} onSelect={setQuick} />

            <FilterBar onClear={clearFilters} showClear={anyFilter}>
              <SearchInput value={search} onChange={setSearch} placeholder="Search Travel ID, employee, department, city, event..." />
              <FilterSelect value={status} onChange={setStatus} allLabel="All Statuses" options={STATUSES} />
              <FilterSelect value={managerF} onChange={setManagerF} allLabel="All Managers" options={managerOptions} />
              <FilterSelect value={deptF} onChange={setDeptF} allLabel="All Departments" options={deptOptions} />
              <DateRangeFilter
                label="Travel date"
                from={dateFrom}
                to={dateTo}
                onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
              />
            </FilterBar>

            <section style={s.panel}>
              {loading
                ? <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 8 }}>Loading...</div>
                : <ResultCount shown={list.length} total={rows.length} noun="requests" />}

              <div className="rw-table-wrap" style={s.tableWrap}>
                {/* Category, Department, Hotel and Requested On hide on laptops;
                    Return, Estimate and Notice on tablets (all still in
                    the details modal); on phones each row becomes a card.
                    Multi-line cells wrap their content in one <div> so it stays
                    stacked when the cell turns into a flex "label value" line. */}
                <table className="rw-stack-table travel-table" style={s.table}>
                  <thead>
                    <tr>
                      {[
                        ["Travel ID"], ["Employee"], ["Category", "rw-col-lg"], ["Department", "rw-col-lg"],
                        ["Route"], ["Departure"], ["Return", "rw-col-md"], ["Hotel", "rw-col-lg"],
                        ["Est. Travel Cost", "rw-col-md"], ["Notice", "rw-col-md"], ["Approving Manager"],
                        ["Status"], ["Admin Booking"], ["Requested On", "rw-col-lg"], ["Action"],
                      ].map(([h, cls]) => (
                        <th key={h} className={cls} style={s.th}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((t) => (
                      <tr key={t._id} className="travel-row" title="Click to view full details" onClick={() => setDetail(t)}>
                        <td data-label="Travel ID" style={{ ...s.td, fontWeight: 700, whiteSpace: "nowrap" }}>{t.travel_id}</td>
                        <td data-label="Employee" style={s.td}>
                          <div>
                            {t.employee}{t.empid && <div style={s.sub}>{t.empid}</div>}
                            {t.coTravellers?.length > 0 && (
                              <div style={s.sub} title={t.coTravellers.join(", ")}>+ {t.coTravellers.length} more: {t.coTravellers.join(", ")}</div>
                            )}
                          </div>
                        </td>
                        <td className="rw-col-lg" data-label="Category" style={{ ...s.td, whiteSpace: "nowrap" }}><div>{t.category || "—"}{t.designation && <div style={s.sub}>{t.designation}</div>}</div></td>
                        <td className="rw-col-lg" data-label="Department" style={s.td}>{t.dept}</td>
                        <td data-label="Route" style={s.td}>{t.from} → {t.to}</td>
                        <td data-label="Departure" style={{ ...s.td, whiteSpace: "nowrap" }}>
                          <div>
                            {fmtDate(t.outDate)}
                            {t.outTime && <div style={s.sub}>{t.outTime}</div>}
                            {t.bookingType === "Tatkal" && <div style={s.sub}>Tatkal</div>}
                          </div>
                        </td>
                        <td className="rw-col-md" data-label="Return" style={{ ...s.td, whiteSpace: "nowrap" }}>
                          {t.returnRequired === "Yes" ? <div>{fmtDate(t.returnDate)}<div style={s.sub}>{modeText(t.returnMode, t.returnModeOther)}</div></div> : <span style={s.sub}>Not required</span>}
                        </td>
                        <td className="rw-col-lg" data-label="Hotel" style={s.td}>
                          {t.hotel === "Yes" ? <div>{t.hotelAddress || "—"}<div style={s.sub}>{fmtDate(t.checkin)} – {fmtDate(t.checkout)}</div></div> : <span style={s.sub}>Not required</span>}
                        </td>
                        <td className="rw-col-md" data-label="Est. Travel Cost" style={{ ...s.td, whiteSpace: "nowrap" }}>
                          <div>
                            {money(t.estimate)}
                            {t.bookingCost != null && (
                              <div style={{ ...s.sub, color: t.bookingCost > t.estimate ? "#b91c1c" : "#166534" }}>Actual {money(t.bookingCost)}</div>
                            )}
                          </div>
                        </td>
                        <td className="rw-col-md" data-label="Notice" style={s.td}>
                          <div>
                            <div style={{ whiteSpace: "nowrap" }}>{t.noticeLateDays > 0 ? `${t.noticeLateDays} day(s) late` : t.noticeDeadline ? "On time" : "—"}</div>
                            {t.noticeDeadline && <div style={s.sub}>Due by {fmtDue(t.noticeDeadline)}</div>}
                            <div style={s.sub}>Score: <Score value={t.employeeScore} /></div>
                            {t.eventName && <div style={s.sub}>{t.eventName}</div>}
                          </div>
                        </td>
                        <td data-label="Manager" style={s.td}>
                          <div>
                            {t.manager || "—"}
                            {t.managerActionAt && <div style={s.sub}>{t.status === "Rejected by Manager" ? "Rejected" : "Approved"} {fmtDateTime(t.managerActionAt)}</div>}
                            {t.managerRemarks && <div style={s.sub}>“{t.managerRemarks}”</div>}
                            {t.managerEscalatedAt && <div style={{ ...s.sub, color: "#b91c1c" }}>Escalated</div>}
                          </div>
                        </td>
                        <td data-label="Status" style={s.td}><Badge kind={statusKind(t.status)}>{t.status}</Badge></td>
                        <td data-label="Admin Booking" style={s.td}>
                          {t.adminDueAt ? (
                            <div>
                              <div style={{ whiteSpace: "nowrap" }}>Due {fmtDateTime(t.adminDueAt)}</div>
                              {t.adminActionAt && <div style={s.sub}>{t.status === "Booked" ? "Booked" : "Closed"} {fmtDateTime(t.adminActionAt)}</div>}
                              {t.adminDelayDays > 0 && <div style={{ ...s.sub, color: "#b91c1c" }}>{t.adminDelayDays} day(s) late · {t.shortNotice ? "short notice, not scored" : `score ${t.adminScore}`}</div>}
                              {t.adminEscalatedAt && <div style={{ ...s.sub, color: "#b91c1c" }}>Escalated</div>}
                              {t.bookingDetails && <div style={s.sub}>{t.bookingDetails}</div>}
                              {(t.bookingAttachments || []).map((a) => (
                                <div key={a.url} style={s.sub}>
                                  📎 <a href={`${API}${a.url}`} target="_blank" rel="noreferrer" style={{ color: "#1976d2" }} onClick={(e) => e.stopPropagation()}>{a.name}</a>
                                </div>
                              ))}
                            </div>
                          ) : <span style={s.sub}>—</span>}
                        </td>
                        <td className="rw-col-lg" data-label="Requested On" style={{ ...s.td, whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                        <td style={s.td} onClick={(e) => e.stopPropagation()}>
                          <ActionButton t={t} tab={tab} isAdmin={isAdmin} onAction={setAction} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!loading && !list.length && (
                  <div style={s.empty}>
                    {rows.length
                      ? "No requests match the filters."
                      : tab === "approvals"
                        ? "Nothing waiting for your approval."
                        : tab === "mine"
                          ? "No travel requests yet. Click “New Travel Request” to raise one."
                          : "No requests here yet."}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>

      <style>{`.travel-row { cursor: pointer; } .travel-row:hover td { background: #f5f9ff; }
        @media (min-width: 1281px) { .rw-table-wrap > table.travel-table { min-width: 1300px; } }`}</style>

      {detail && !action && (
        <DetailsModal
          t={detail}
          action={<ActionButton t={detail} tab={tab} isAdmin={isAdmin} onAction={setAction} />}
          onClose={() => setDetail(null)}
        />
      )}

      {action && (
        <ActionModal
          action={action}
          token={token}
          onClose={() => setAction(null)}
          onDone={() => { setAction(null); setDetail(null); load(); }}
        />
      )}
    </div>
  );
}

function ActionButton({ t, tab, isAdmin, onAction }) {
  if (t.status === "Pending Manager Approval" && tab === "approvals")
    return <button style={s.btn("#1976d2")} onClick={() => onAction({ kind: "manager", trip: t })}>Approve / Reject</button>;
  if (t.status === "Pending Admin Booking" && isAdmin && tab !== "mine")
    return <button style={s.btn("#16a34a")} onClick={() => onAction({ kind: "admin", trip: t })}>Book / Cancel</button>;
  return null;
}

// Read-only view of everything on a request, opened by clicking a table row.
function DetailsModal({ t, action, onClose }) {
  const Section = ({ title, children }) => (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 11, fontWeight: 800, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>{title}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))", gap: "8px 16px" }}>{children}</div>
    </div>
  );
  const F = ({ label, children, wide }) =>
    children === "" || children == null ? null : (
      <div style={wide ? { gridColumn: "1 / -1" } : undefined}>
        <div style={{ fontSize: 11, color: "#6b7280" }}>{label}</div>
        <div style={{ fontSize: 13, color: "#111827", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{children}</div>
      </div>
    );

  return (
    <Modal open onClose={onClose} maxWidth={760}>
      <div style={{ padding: "clamp(16px, 5vw, 24px)", maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>{t.travel_id}</h3>
          <Badge kind={statusKind(t.status)}>{t.status}</Badge>
        </div>
        <div style={{ fontSize: 13, color: "#4b5563", marginTop: 4 }}>
          {t.from} → {t.to} · Requested {fmtDateTime(t.createdAt)}
        </div>

        <Section title="Employee">
          <F label="Name">{t.employee}{t.empid ? ` (${t.empid})` : ""}</F>
          <F label="Other employees travelling">{t.coTravellers?.length ? t.coTravellers.join(", ") : null}</F>
          <F label="Email">{t.employeeEmail}</F>
          <F label="Designation / Category">{[t.designation, t.category].filter(Boolean).join(" · ")}</F>
          <F label="Department">{t.dept}</F>
          <F label="Purpose" wide>{t.purpose}</F>
        </Section>

        <Section title="Journey">
          <F label="Journey type">{[t.journeyType, t.bookingType].filter(Boolean).join(" · ")}</F>
          <F label="Departure">{fmtDate(t.outDate)}{t.outTime ? ` · ${t.outTime}` : ""}</F>
          <F label="Mode">{[modeText(t.outMode, t.outModeOther), t.railEntitlement].filter(Boolean).join(" · ")}</F>
          <F label="Return">
            {t.returnRequired === "Yes"
              ? `${t.returnFrom || t.to} → ${t.returnTo || t.from} · ${fmtDate(t.returnDate)}${t.returnTime ? ` · ${t.returnTime}` : ""}${t.returnMode ? ` · ${modeText(t.returnMode, t.returnModeOther)}` : ""}`
              : "Not required"}
          </F>
          {t.noticeDeadline && (
            <F label="Notice">
              Due by {fmtDue(t.noticeDeadline)} ({ruleText(t)}) ·{" "}
              {t.noticeLateDays > 0
                ? <span style={{ color: "#b91c1c" }}>{t.noticeLateDays} day(s) late · score {t.employeeScore}</span>
                : "on time"}
            </F>
          )}
        </Section>

        <Section title="Hotel">
          {t.hotel === "Yes" ? (
            <>
              <F label="Address">{t.hotelAddress || "—"}</F>
              <F label="Stay">{fmtDate(t.checkin)} – {fmtDate(t.checkout)}{t.nights ? ` · ${t.nights} night(s)` : ""}</F>
              <F label="Room">{t.room}</F>
            </>
          ) : <F label="Hotel">Not required</F>}
        </Section>

        <Section title="Cost">
          <F label="Estimated Total Travel Cost">{money(t.estimate)}</F>
          <F label="Petty Cash">{t.pettyCash === "Yes" ? `Yes — ${money(t.pettyCashAmount)}` : "Not required"}</F>
          <F label="Actual booking cost">
            {t.bookingCost != null ? (
              <span style={{ color: t.bookingCost > t.estimate ? "#b91c1c" : "#166534", fontWeight: 700 }}>
                {money(t.bookingCost)}
                {t.bookingCost !== t.estimate && ` (${t.bookingCost > t.estimate ? "+" : "−"}${money(Math.abs(t.bookingCost - t.estimate))})`}
              </span>
            ) : "—"}
          </F>
          <F label="Employee remarks" wide>{t.remarks}</F>
        </Section>

        {t.eventName && (
          <Section title="Event">
            <F label="Event">{t.eventName}</F>
            <F label="Event date">{fmtDate(t.eventDate)}</F>
            <F label="Event → request">{t.eventLagDays === 0 ? "Same day" : `${t.eventLagDays} day(s)`}</F>
          </Section>
        )}

        <Section title="Manager approval">
          <F label="Approving manager">{t.manager}{t.managerEmail ? ` · ${t.managerEmail}` : ""}</F>
          <F label="Action">{t.managerActionAt ? `${t.managerActionBy || t.manager} · ${fmtDateTime(t.managerActionAt)}` : "Pending"}</F>
          <F label="Remarks" wide>{t.managerRemarks}</F>
        </Section>

        {t.adminDueAt && (
          <Section title="Admin booking">
            <F label="Due by">{fmtDateTime(t.adminDueAt)}</F>
            <F label="Action">{t.adminActionAt ? `${t.adminActionBy} · ${fmtDateTime(t.adminActionAt)}` : "Pending"}</F>
            {t.adminDelayDays > 0 && <F label="Delay"><span style={{ color: "#b91c1c" }}>{t.adminDelayDays} day(s) late · {t.shortNotice ? "short notice, not scored" : `score ${t.adminScore}`}</span></F>}
            <F label="Booking details" wide>{t.bookingDetails}</F>
            {(t.bookingAttachments || []).length > 0 && (
              <F label="Attachments" wide>
                {t.bookingAttachments.map((a) => (
                  <div key={a.url}>📎 <a href={`${API}${a.url}`} target="_blank" rel="noreferrer" style={{ color: "#1976d2" }}>{a.name}</a></div>
                ))}
              </F>
            )}
            <F label="Admin remarks" wide>{t.adminRemarks}</F>
          </Section>
        )}

        {(t.activity || []).length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>Activity</div>
            {t.activity.map((a, i) => (
              <div key={i} style={{ fontSize: 12, padding: "6px 0", borderTop: i ? "1px solid #f3f4f6" : 0 }}>
                <b style={{ textTransform: "capitalize" }}>{a.action}</b> · {a.by_name || "System"} · <span style={{ color: "#6b7280" }}>{fmtDateTime(a.at)}</span>
                {a.message && <div style={{ color: "#4b5563", whiteSpace: "pre-wrap" }}>{a.message}</div>}
              </div>
            ))}
          </div>
        )}

        {action && <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>{action}</div>}
      </div>
    </Modal>
  );
}

function ActionModal({ action, token, onClose, onDone }) {
  const { kind, trip: t } = action;
  const [remarks, setRemarks] = useState("");
  const [bookingDetails, setBookingDetails] = useState("");
  const [bookingCost, setBookingCost] = useState("");
  const [attachments, setAttachments] = useState([]); // [{ name, url }]
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const addFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true);
    setError("");
    for (const file of files) {
      try {
        const body = new FormData();
        body.append("file", file);
        const res = await fetch(`${API}/api/uploads`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) setAttachments((a) => [...a, { name: data.name, url: data.url }]);
        else setError(data.message || (res.status === 413 ? `${file.name} is larger than 10 MB` : `Could not upload ${file.name}`));
      } catch {
        setError(`Could not upload ${file.name}`);
      }
    }
    setUploading(false);
  };

  const submit = async (choice) => {
    setBusy(true);
    setError("");
    const r =
      kind === "manager"
        ? await travelApi(token, `/requests/${t._id}/manager-decision`, { method: "POST", body: { decision: choice, remarks } })
        : await travelApi(token, `/requests/${t._id}/admin-action`, { method: "POST", body: { action: choice, bookingDetails, bookingCost, remarks, attachments } });
    setBusy(false);
    if (r.ok) onDone();
    else setError(errorMessage(r, "Could not save"));
  };

  return (
    <Modal open onClose={onClose} maxWidth={560}>
      <div style={{ padding: "clamp(16px, 5vw, 24px)" }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 18 }}>{kind === "manager" ? "Approve or Reject" : "Book or Cancel"} · {t.travel_id}</h3>
        <div style={{ fontSize: 13, color: "#4b5563" }}>
          {t.employee} · {t.from} → {t.to} · {fmtDate(t.outDate)} {t.outTime && `(${t.outTime})`} · {money(t.estimate)}
        </div>
        {t.noticeDeadline && (
          <div style={{ marginTop: 10, fontSize: 13, background: t.noticeLateDays > 0 ? "#fef2f2" : "#f0fdf4", borderRadius: 8, padding: "8px 12px" }}>
            Should have been requested by <b>{fmtDue(t.noticeDeadline)}</b> ({ruleText(t)}) · requested {fmtDateTime(t.createdAt)}
            {t.noticeLateDays > 0 ? <> — <b>{t.noticeLateDays} day(s) late</b>, late score <b>{t.employeeScore}</b></> : " — on time"}
          </div>
        )}
        {t.eventName && (
          <div style={{ marginTop: 10, fontSize: 13, background: "#eff6ff", borderRadius: 8, padding: "8px 12px" }}>
            Event “{t.eventName}” created {fmtDateTime(t.eventCreatedAt)} · request raised {fmtDateTime(t.createdAt)} ·{" "}
            <b>{t.eventLagDays === 0 ? "same day" : `${t.eventLagDays} day(s) later`}</b>
          </div>
        )}
        {kind === "admin" && t.adminDueAt && (
          <div style={{ marginTop: 10, fontSize: 13, background: t.adminDelayDays > 0 ? "#fef2f2" : "#f0fdf4", borderRadius: 8, padding: "8px 12px" }}>
            Booking due by <b>{fmtDateTime(t.adminDueAt)}</b>
            {t.adminDelayDays > 0 && <> — <b>{t.adminDelayDays} day(s) late</b>, {t.shortNotice ? "short notice — admin not scored" : `admin score ${t.adminScore}`}</>}
          </div>
        )}

        {kind === "admin" && (
          <>
            <label style={s.label}>Booking details (PNR / ticket / hotel confirmation) — details or attachment required to book</label>
            <textarea style={{ ...s.input, minHeight: 80 }} value={bookingDetails} onChange={(e) => setBookingDetails(e.target.value)} />

            <label style={s.label}>Booking cost (₹) — required to book</label>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <input type="number" min="0" step="1" inputMode="decimal" placeholder="Actual amount spent"
                style={{ ...s.input, flex: "1 1 160px", maxWidth: 220 }} value={bookingCost} onChange={(e) => setBookingCost(e.target.value)} />
              <span style={s.sub}>
                Estimated travel cost {money(t.estimate)}
                {bookingCost !== "" && +bookingCost > +t.estimate && (
                  <b style={{ color: "#b91c1c" }}> · {money(bookingCost - t.estimate)} over</b>
                )}
              </span>
            </div>

            <label style={s.label}>Attachments (tickets, hotel voucher — max 10 MB each)</label>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <label style={{ ...s.btn("#eef2ff", "#3730a3"), border: "1px dashed #a5b4fc", padding: "8px 12px", opacity: uploading || busy ? 0.6 : 1 }}>
                📎 {uploading ? "Uploading..." : "Add files"}
                <input type="file" multiple hidden disabled={uploading || busy} onChange={addFiles}
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt" />
              </label>
              {!attachments.length && !uploading && <span style={s.sub}>No files attached</span>}
            </div>
            {attachments.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                {attachments.map((a, i) => (
                  <div key={a.url} style={{ display: "flex", alignItems: "center", gap: 8, background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 8, padding: "6px 10px", fontSize: 13 }}>
                    <a href={`${API}${a.url}`} target="_blank" rel="noreferrer" style={{ flex: 1, color: "#1976d2", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</a>
                    <button type="button" disabled={busy} title="Remove" onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}
                      style={{ border: 0, background: "none", color: "#b91c1c", cursor: "pointer", fontSize: 16, lineHeight: 1 }}>×</button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <label style={s.label}>Remarks {kind === "manager" ? "(required to reject)" : "(required to cancel)"}</label>
        <textarea style={{ ...s.input, minHeight: 70 }} value={remarks} onChange={(e) => setRemarks(e.target.value)} />

        {error && <div style={{ ...s.error, marginTop: 12 }}>{error}</div>}

        <div style={{ display: "flex", gap: 10, marginTop: 16, justifyContent: "flex-end", flexWrap: "wrap" }}>
          {kind === "manager" ? (
            <>
              <button disabled={busy} style={s.btn("#dc2626")} onClick={() => submit("reject")}>Reject</button>
              <button disabled={busy} style={s.btn("#16a34a")} onClick={() => submit("approve")}>Approve → send to Admin</button>
            </>
          ) : (
            <>
              <button disabled={busy || uploading} style={s.btn("#dc2626")} onClick={() => submit("cancelled")}>Cancel Request</button>
              <button disabled={busy || uploading} style={s.btn("#16a34a")} onClick={() => submit("booked")}>Mark Booked</button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ScoresView({ scores, loading }) {
  if (loading && !scores) return <div style={s.empty}>Loading...</div>;
  if (!scores) return null;
  const table = (title, note, rows, cols) => (
    <section style={{ ...s.panel, marginBottom: 16 }}>
      <h3 style={{ margin: "0 0 4px" }}>{title}</h3>
      <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 12 }}>{note}</div>
      <div className="rw-table-wrap" style={s.tableWrap}>
        <table className="rw-stack-table" style={s.table}>
          <thead><tr>{cols.map(([h]) => <th key={h} style={s.th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.email || r.name}>{cols.map(([h, f]) => <td key={h} data-label={h} style={s.td}><div>{f(r)}</div></td>)}</tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div style={s.empty}>No scores yet.</div>}
      </div>
    </section>
  );
  return (
    <>
      {table(
        "Employee — late travel requests",
        "−1 point for each day a travel request is raised late: Flight, Train and Bus need 1 month's notice, Company Car 24 hours, Hired Car 12 hours. Own Vehicle and Other are not scored.",
        scores.employees,
        [["Employee", (r) => <>{r.name}<div style={s.sub}>{r.email}</div></>], ["Requests", (r) => r.requests], ["Late Requests", (r) => r.lateRequests], ["Score", (r) => <Score value={r.score} />]]
      )}
      {table(
        "Admin — late bookings",
        "−1 point for each day tickets are arranged after the 2-day booking window (counted live while still pending).",
        scores.admins,
        [["Admin", (r) => <>{r.name}<div style={s.sub}>{r.email}</div></>], ["Handled", (r) => r.handled], ["Late", (r) => r.late], ["Score", (r) => <Score value={r.score} />]]
      )}
    </>
  );
}
