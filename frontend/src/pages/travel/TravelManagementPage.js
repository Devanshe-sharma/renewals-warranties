import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { UserContext } from "../../context/UserContext";
import TravelRequestForm from "./TravelRequestForm";
import { API, travelApi, errorMessage, fmtDate, fmtDateTime, fmtDue, modeText } from "./travelStore";
import TopBar from "../../bo/TopBar";
import Icon from "../../bo/icons";
import {
  Pill, DateCell, filterRows, includesText, sortRows, useListState, ListPanel, ListTable,
  RecordPanel, downloadCsv,
} from "../../bo/ListKit";
import "../../bo/bo.css";

// Travel Management, built on the Brisk Olive norm (like Tickets):
//   /travel?tab=mine|approvals|admin|all   list page per sub-menu
//   /travel?tab=…&trip=ID                  record page
//   /travel?new=1                          new travel request
//   /travel?tab=scores                     employee and admin scores
// The emails link to /travel?tab=…, so those URLs must keep working.

const TABS = {
  mine: "My Requests",
  approvals: "Pending My Approval",
  admin: "Admin Booking Queue",
  all: "All Requests",
  scores: "Scores",
};

const STATUSES = ["Pending Manager Approval", "Pending Admin Booking", "Booked", "Rejected by Manager", "Cancelled by Admin"];
const STATUS_TONE = {
  "Pending Manager Approval": "warning",
  "Pending Admin Booking": "info",
  Booked: "success",
  "Rejected by Manager": "danger",
  "Cancelled by Admin": "",
};
const STAGES = ["Manager Approval", "Admin Booking", "Booked"];
const stageOf = (status) =>
  status === "Booked" ? 2 : status === "Pending Admin Booking" || status === "Cancelled by Admin" ? 1 : 0;

// ── Formats ───────────────────────────────────────────────────────────────
const money = (n) => (n == null || n === "" ? "—" : "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN"));
const minus = (n) => (n < 0 ? `−${Math.abs(n)}` : String(n ?? 0));
const days = (n) => `${n} day${n === 1 ? "" : "s"}`;
const ymdIST = (d = new Date()) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const slotName = (slot) => (slot || "").split(" (")[0];
const monthOf = (ymd) => (ymd ? fmtDate(ymd).replace(/^\d+\s/, "") : "No Date");
// Requests from before per-mode notice rules (Dec 2026) were all 1 month.
const ruleText = (t) => t.noticeRule || "1 month before departure";

// Admin booking, as the norm's general statuses (Done / Not Yet Due / Due /
// Overdue). null while the request isn't with Admin.
function booking(t) {
  const late = t.adminDelayDays > 0;
  const lateNote = late
    ? `${days(t.adminDelayDays)} late · ${t.shortNotice ? "Not scored" : minus(t.adminScore ?? -t.adminDelayDays)}`
    : "";
  if (t.status === "Booked") return { key: late ? "late" : "inTime", word: "Done", tone: "success", note: late ? lateNote : "In time" };
  if (t.status === "Pending Admin Booking") {
    if (late) return { key: "overdue", word: "Overdue", tone: "danger", note: lateNote };
    if (t.adminDueAt && ymdIST(t.adminDueAt) <= ymdIST()) return { key: "due", word: "Due", tone: "info", note: "" };
    return { key: "notDue", word: "Not Yet Due", tone: "", note: "" };
  }
  return null;
}

// The employee's notice: on time, late (scored), or a mode with no rule.
function notice(t) {
  if (!t.noticeDeadline) return { key: "none", word: "Not Scored", tone: "", note: "" };
  if (t.noticeLateDays > 0) return { key: "late", word: "Late", tone: "warning", note: `${days(t.noticeLateDays)} · ${minus(t.employeeScore)}` };
  return { key: "onTime", word: "On Time", tone: "success", note: "" };
}

// Default order: whatever needs action first (booking overdue, due, awaiting
// the manager, booking not yet due), then newest first.
const actionRank = (t) => {
  const b = booking(t);
  if (b?.key === "overdue") return 0;
  if (b?.key === "due") return 1;
  if (t.status === "Pending Manager Approval") return 2;
  if (b?.key === "notDue") return 3;
  return 4;
};
const byAction = (a, b) => actionRank(a) - actionRank(b) || new Date(b.createdAt) - new Date(a.createdAt);

// ── KPI chips, filters, group by ──────────────────────────────────────────
const isStatus = (s) => (t) => t.status === s;
const KPIS = [
  { key: "all", label: "Total", test: () => true },
  { key: "pendingMgr", label: "Awaiting Manager", tone: "warning", test: isStatus("Pending Manager Approval") },
  { key: "pendingAdm", label: "Awaiting Booking", tone: "info", test: isStatus("Pending Admin Booking") },
  { key: "overdue", label: "Booking Overdue", tone: "danger", test: (t) => booking(t)?.key === "overdue" },
  { key: "booked", label: "Booked", tone: "success", test: isStatus("Booked") },
  { key: "late", label: "Late Requests", tone: "warning", test: (t) => t.noticeLateDays > 0 },
];

const monthOffset = (ymd, n) => {
  const d = new Date(`${ymdIST()}T00:00:00Z`);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  return ymd?.slice(0, 7) === d.toISOString().slice(0, 7);
};
const isMode = (...modes) => (t) => modes.includes(t.outMode);
const FILTER_GROUPS = [
  { key: "status", label: "Status", options: STATUSES.map((s) => ({ key: `s:${s}`, label: s, test: isStatus(s) })) },
  {
    key: "mode", label: "Mode", options: [
      { key: "m:flight", label: "Flight", test: isMode("Flight") },
      { key: "m:train", label: "Train", test: isMode("Train") },
      { key: "m:bus", label: "Bus", test: isMode("Bus") },
      { key: "m:company", label: "Company Car", test: isMode("Company Car") },
      { key: "m:hired", label: "Hired Car", test: isMode("Hired Car", "Hired Cab") },
      { key: "m:own", label: "Own Vehicle", test: isMode("Own Vehicle") },
      { key: "m:other", label: "Other", test: isMode("Other") },
    ],
  },
  {
    key: "notice", label: "Notice", options: [
      { key: "n:onTime", label: "Requested On Time", test: (t) => notice(t).key === "onTime" },
      { key: "n:late", label: "Requested Late", test: (t) => notice(t).key === "late" },
      { key: "n:none", label: "Not Scored", test: (t) => notice(t).key === "none" },
      { key: "n:escalated", label: "Escalated", test: (t) => !!(t.managerEscalatedAt || t.adminEscalatedAt) },
    ],
  },
  {
    key: "departure", label: "Departure", options: [
      { key: "d:upcoming", label: "Upcoming", test: (t) => (t.outDate || "") >= ymdIST() },
      { key: "d:month", label: "Departing This Month", test: (t) => monthOffset(t.outDate, 0) },
      { key: "d:next", label: "Departing Next Month", test: (t) => monthOffset(t.outDate, 1) },
      { key: "d:past", label: "Already Departed", test: (t) => !!t.outDate && t.outDate < ymdIST() },
    ],
  },
  {
    key: "needs", label: "Needs", options: [
      { key: "x:hotel", label: "Hotel Required", test: (t) => t.hotel === "Yes" },
      { key: "x:return", label: "Return Journey", test: (t) => t.returnRequired === "Yes" },
      { key: "x:petty", label: "Petty Cash", test: (t) => t.pettyCash === "Yes" },
      { key: "x:event", label: "Linked to an Event", test: (t) => !!t.eventName },
    ],
  },
];

const GROUP_BYS = [
  { key: "status", label: "Status", value: (t) => t.status },
  { key: "booking", label: "Booking", value: (t) => booking(t)?.word || "Not With Admin" },
  { key: "manager", label: "Approving Manager", value: (t) => t.manager || "Not Set" },
  { key: "employee", label: "Employee", value: (t) => t.employee || "Not Set", notMine: true },
  { key: "dept", label: "Department", value: (t) => t.dept || "Not Set" },
  { key: "mode", label: "Mode", value: (t) => (t.outMode === "Hired Cab" ? "Hired Car" : t.outMode || "Not Set") },
  { key: "category", label: "Category", value: (t) => t.category || "Not Set" },
  { key: "month", label: "Departure Month", value: (t) => monthOf(t.outDate) },
];

const SEARCH_FIELDS = [
  { field: "all", label: "Travel Request" },
  { field: "employee", label: "Employee" },
  { field: "route", label: "City" },
  { field: "manager", label: "Approving Manager" },
];
const searchMatch = (t, field, q) => {
  const travellers = [t.employee, t.empid, ...(t.coTravellers || [])];
  if (field === "employee") return includesText(q, ...travellers);
  if (field === "route") return includesText(q, t.from, t.to, t.returnFrom, t.returnTo, t.hotelAddress);
  if (field === "manager") return includesText(q, t.manager, t.managerEmail);
  return includesText(q, t.travel_id, ...travellers, t.dept, t.from, t.to, t.manager, t.eventName, t.purpose);
};

// ── Table columns ─────────────────────────────────────────────────────────
const idNumber = (t) => +((t.travel_id || "").match(/(\d+)$/) || [])[1] || 0;
const COLUMNS = [
  {
    key: "id", label: "Travel ID", sortValue: idNumber,
    cell: (t) => <span className="bo-strong">{t.travel_id}</span>,
  },
  {
    key: "employee", label: "Employee", sortValue: (t) => (t.employee || "").toLowerCase(),
    cell: (t) => (
      <>
        {t.employee}
        {t.coTravellers?.length > 0
          ? <span className="bo-sub" title={t.coTravellers.join(", ")}>+ {t.coTravellers.length} more</span>
          : t.empid && <span className="bo-sub">{t.empid}</span>}
      </>
    ),
  },
  {
    key: "route", label: "Route", sortValue: (t) => `${t.from} ${t.to}`.toLowerCase(),
    cell: (t) => <>{t.from} → {t.to}<span className="bo-sub">{modeText(t.outMode, t.outModeOther)}</span></>,
  },
  {
    key: "departure", label: "Departure", num: true, className: "bo-num", sortValue: (t) => t.outDate || "",
    cell: (t) => <DateCell date={t.outDate && fmtDate(t.outDate)} time={[slotName(t.outTime), t.bookingType === "Tatkal" && "Tatkal"].filter(Boolean).join(" · ")} />,
  },
  {
    key: "return", label: "Return", num: true, className: "bo-num", sortValue: (t) => (t.returnRequired === "Yes" ? t.returnDate || "" : ""),
    cell: (t) => <DateCell date={t.returnRequired === "Yes" && t.returnDate ? fmtDate(t.returnDate) : ""} time={t.returnRequired === "Yes" ? slotName(t.returnTime) : ""} />,
  },
  {
    key: "estimate", label: "Est. Cost", num: true, className: "bo-num", sortValue: (t) => +t.estimate || 0,
    cell: (t) => (
      <>
        {money(t.estimate)}
        {t.bookingCost != null && (
          <span className={`bo-sub${t.bookingCost > t.estimate ? " bo-neg" : ""}`}>Actual {money(t.bookingCost)}</span>
        )}
      </>
    ),
  },
  {
    key: "manager", label: "Approving Manager", sortValue: (t) => (t.manager || "").toLowerCase(),
    cell: (t) => t.manager || <span className="bo-dash">—</span>,
  },
  {
    key: "status", label: "Status", sortValue: (t) => STATUSES.indexOf(t.status),
    cell: (t) => <Pill tone={STATUS_TONE[t.status]}>{t.status}</Pill>,
  },
  {
    key: "booking", label: "Booking", sortValue: actionRank,
    cell: (t) => {
      const b = booking(t);
      return b ? <><Pill tone={b.tone}>{b.word}</Pill>{b.note && <span className="bo-note">{b.note}</span>}</> : <span className="bo-dash">—</span>;
    },
  },
  {
    key: "notice", label: "Notice", sortValue: (t) => t.employeeScore || 0,
    cell: (t) => { const n = notice(t); return <><Pill tone={n.tone}>{n.word}</Pill>{n.note && <span className="bo-note">{n.note}</span>}</>; },
  },
  {
    key: "requested", label: "Requested On", num: true, className: "bo-num", sortValue: (t) => +new Date(t.createdAt),
    cell: (t) => <DateCell date={fmtDate(t.createdAt)} time={fmtDateTime(t.createdAt).split(", ")[1]} />,
  },
];

const EMPTY_TEXT = {
  mine: "No travel requests yet.",
  approvals: "Nothing waiting for your approval.",
  admin: "No requests in the booking queue.",
  all: "No travel requests yet.",
};

export default function TravelManagementPage() {
  const { user, token } = useContext(UserContext);
  const [params, setParams] = useSearchParams();
  const tab = TABS[params.get("tab")] ? params.get("tab") : "mine";
  const tripId = params.get("trip");
  const isNew = params.get("new") === "1";
  const go = (extra = {}) => setParams({ ...(tab !== "mine" ? { tab } : {}), ...extra });

  const [rows, setRows] = useState([]);
  const [me, setMe] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [isApprover, setIsApprover] = useState(false);
  const [pendingCounts, setPendingCounts] = useState({ approvals: 0, admin: 0 });
  const [scores, setScores] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const list = useListState([tab]);
  const { view, sort, selected, reset } = list;

  const load = useCallback(async () => {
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
        setMe(r.data.me || "");
      } else setError(errorMessage(r, "Could not load travel requests"));
    }
    // Counts for the action sub-menus.
    const [a, b] = await Promise.all([travelApi(token, "/requests?tab=approvals"), travelApi(token, "/requests?tab=admin")]);
    if (a.ok) {
      setIsAdmin(a.data.isAdmin);
      setMe(a.data.me || "");
      // Has anyone ever picked me as their approving manager? Only then do I
      // get "Pending My Approval".
      setIsApprover(a.data.data.length > 0);
    }
    setPendingCounts({
      approvals: a.ok ? a.data.data.filter(isStatus("Pending Manager Approval")).length : 0,
      admin: b.ok ? b.data.data.filter(isStatus("Pending Admin Booking")).length : 0,
    });
    setLoading(false);
  }, [tab, token]);

  useEffect(() => { setLoading(true); load(); }, [load]);
  // Each sub-menu loads a different set of rows, so each starts unfiltered.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reset(); }, [tab]);

  // Employees see their own requests (plus approvals, if they're someone's
  // approving manager). Admin and Management see everything.
  const visibleTabs = isAdmin ? Object.keys(TABS) : ["mine", ...(isApprover ? ["approvals"] : [])];
  useEffect(() => {
    // Someone without access landed on a hidden tab (old link): back to theirs.
    if (!loading && !visibleTabs.includes(tab)) setParams({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, isAdmin, isApprover, tab]);

  const groupBys = GROUP_BYS.filter((g) => !(g.notMine && tab === "mine"));
  const filtered = useMemo(
    () => sortRows(filterRows(rows, view, { kpis: KPIS, filterGroups: FILTER_GROUPS, searchMatch }), sort, COLUMNS, byAction),
    [rows, view, sort]
  );
  const counts = useMemo(() => Object.fromEntries(KPIS.map((k) => [k.key, rows.filter(k.test).length])), [rows]);

  const count = (n) => (n > 0 ? <span className="bo-count">{n}</span> : null);
  const frame = (children) => (
    <div className="bo bo-page">
      <TopBar
        menus={visibleTabs.map((k) => ({
          to: k === "mine" ? "/travel" : `/travel?tab=${k}`,
          active: !isNew && tab === k,
          label: <>{TABS[k]}{k === "approvals" && count(pendingCounts.approvals)}{k === "admin" && count(pendingCounts.admin)}</>,
        }))}
      />
      {children}
    </div>
  );

  // ── New request ────────────────────────────────────────────────────────
  if (isNew) {
    return frame(
      <>
        <RecordPanel listName={TABS[tab]} onBack={() => go()} recordName="New" />
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <TravelRequestForm
              onSave={(trip) => { load().then(() => setParams(trip?._id ? { trip: trip._id } : {})); }}
              onCancel={() => go()}
            />
          </article>
        </div>
      </>
    );
  }

  // ── Scores ─────────────────────────────────────────────────────────────
  if (tab === "scores") {
    return frame(
      <>
        <div className="bo-panel" style={{ gap: 14 }}>
          <div className="bo-prow" style={{ minHeight: 32 }}><h1 className="bo-h1">Scores</h1></div>
          <div className="bo-prow bo-prow-actions"><div /><span /><span /></div>
        </div>
        <ScoresView scores={scores} loading={loading} error={error} />
      </>
    );
  }

  // ── Record page ────────────────────────────────────────────────────────
  if (tripId) {
    const trip = rows.find((t) => t._id === tripId) || null;
    const index = filtered.findIndex((t) => t._id === tripId);
    return frame(
      <TripRecord
        key={tripId}
        trip={trip}
        loading={loading}
        listName={TABS[tab]}
        isAdmin={isAdmin}
        me={me}
        token={token}
        position={index >= 0 ? { index, total: filtered.length } : null}
        onPrev={() => index > 0 && go({ trip: filtered[index - 1]._id })}
        onNext={() => index >= 0 && index < filtered.length - 1 && go({ trip: filtered[index + 1]._id })}
        onBack={() => go()}
        onChanged={load}
      />
    );
  }

  // ── List page ──────────────────────────────────────────────────────────
  const grouping = groupBys.find((g) => g.key === view.groupBy);

  const exportSelected = () => {
    const chosen = filtered.filter((t) => selected.has(t._id));
    downloadCsv(
      `travel-requests-${ymdIST()}.csv`,
      ["Travel ID", "Employee", "Employee ID", "Other Travellers", "Department", "Category", "From", "To", "Mode", "Departure", "Time Slot",
        "Return", "Hotel", "Estimated Cost", "Actual Cost", "Approving Manager", "Status", "Booking", "Notice", "Notice Score", "Requested On"],
      chosen.map((t) => {
        const b = booking(t);
        const n = notice(t);
        return [t.travel_id, t.employee, t.empid, (t.coTravellers || []).join(", "), t.dept, t.category, t.from, t.to,
          modeText(t.outMode, t.outModeOther), fmtDate(t.outDate), t.outTime, t.returnRequired === "Yes" ? fmtDate(t.returnDate) : "",
          t.hotel === "Yes" ? t.hotelAddress || "Yes" : "", t.estimate, t.bookingCost ?? "", t.manager, t.status,
          b ? [b.word, b.note].filter(Boolean).join(" · ") : "", [n.word, n.note].filter(Boolean).join(" · "),
          t.employeeScore ?? "", fmtDateTime(t.createdAt)];
      })
    );
  };

  return frame(
    <>
      <ListPanel
        title={TABS[tab]}
        kpis={KPIS}
        counts={counts}
        list={list}
        filterGroups={FILTER_GROUPS}
        groupBys={groupBys}
        searchFields={SEARCH_FIELDS}
        searchPlaceholder="Search travel ID, employee, city, manager, event…"
        favoritesKey={`bo.favorites.travel.${tab}.${user.email}`}
        primary={
          <button className="bo-primary" type="button" onClick={() => go({ new: "1" })}>
            <Icon name="plus" size={14} strokeWidth={3} />New Travel Request
          </button>
        }
        actions={[{ label: "Export", onClick: exportSelected }]}
        total={filtered.length}
        grouping={grouping}
      />
      <ListTable
        list={list}
        rows={filtered}
        columns={COLUMNS}
        grouping={grouping}
        onOpen={(t) => go({ trip: t._id })}
        rowLabel={(t) => t.travel_id}
        loading={loading}
        loadingText="Loading travel requests…"
        error={error}
        emptyText={rows.length ? "No travel requests match this search." : EMPTY_TEXT[tab]}
      />
    </>
  );
}

// ── Record page (FormPageTemplate) ────────────────────────────────────────
function TripRecord({ trip: t, loading, listName, isAdmin, me, token, position, onPrev, onNext, onBack, onChanged }) {
  const [tab, setTab] = useState("details");
  const [formOpen, setFormOpen] = useState(false);
  const [saved, setSaved] = useState("");

  const panel = (actions) => (
    <RecordPanel position={position} onPrev={onPrev} onNext={onNext} listName={listName} onBack={onBack}
      recordName={t ? t.travel_id : "Travel Request"}>
      {actions}
    </RecordPanel>
  );

  if (!t) {
    return (
      <>
        {panel()}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>
              {loading ? "Loading travel request…" : `This travel request isn't in ${listName}.`}
            </p>
          </article>
        </div>
      </>
    );
  }

  const canDecide = t.status === "Pending Manager Approval" && (isAdmin || (t.managerEmail || "").toLowerCase() === me);
  const canBook = t.status === "Pending Admin Booking" && isAdmin;
  const b = booking(t);
  const n = notice(t);
  const stage = stageOf(t.status);
  const activity = t.activity || [];
  const empty = <span className="bo-empty">Not provided</span>;
  const val = (v) => (v === "" || v == null ? empty : v);
  const open = () => { setTab("approval"); setFormOpen(true); setSaved(""); };

  const decision = t.managerActionAt
    ? `${t.status === "Rejected by Manager" ? "Rejected" : "Approved"} by ${t.managerActionBy || t.manager} · ${fmtDateTime(t.managerActionAt)}`
    : t.status === "Pending Manager Approval" ? "Pending" : "";
  const adminDone = t.adminActionAt
    ? `${t.status === "Booked" ? "Booked" : "Cancelled"} by ${t.adminActionBy} · ${fmtDateTime(t.adminActionAt)}`
    : t.status === "Pending Admin Booking" ? "Pending" : "";
  const files = t.bookingAttachments || [];

  return (
    <>
      {panel(
        <>
          <div>
            {canDecide && <button className="bo-primary" type="button" onClick={open}>Approve / Reject</button>}
            {canBook && <button className="bo-primary" type="button" onClick={open}>Book / Cancel</button>}
          </div>
          <div className="bo-segs">
            <button className="bo-seg" type="button" style={{ height: 28 }} onClick={() => window.print()}>Print</button>
          </div>
          <span />
        </>
      )}

      <div className="bo-sheet-ground">
        <article className="bo-sheet">
          <div className="bo-stagebar">
            <div className="bo-stages">
              {STAGES.map((s, i) => (
                <span key={s} className="bo-stage" aria-current={stage === i ? "step" : undefined}>{s}</span>
              ))}
            </div>
            <span><Pill tone={STATUS_TONE[t.status]}>{t.status}</Pill></span>
          </div>

          <div className="bo-rec-head">
            <div style={{ minWidth: 0, flex: "1 1 360px" }}>
              <h2 className="bo-rec-name">{t.from} → {t.to}</h2>
              <div className="bo-rec-sub">
                {t.travel_id} · {t.employee}{t.empid ? ` (${t.empid})` : ""} · Requested {fmtDateTime(t.createdAt)}
              </div>
              <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                <Pill tone="teal">{modeText(t.outMode, t.outModeOther)}</Pill>
                {t.journeyType && <Pill>{t.journeyType}</Pill>}
                {t.bookingType === "Tatkal" && <Pill tone="warning">Tatkal</Pill>}
                <Pill tone={n.tone}>{n.word === "Late" ? "Requested Late" : n.word === "On Time" ? "Requested On Time" : "Notice Not Scored"}</Pill>
              </span>
            </div>
            <div className="bo-stats">
              <div className="bo-stat"><span><b>{fmtDate(t.outDate)}</b>Departure{t.outTime && ` · ${slotName(t.outTime)}`}</span></div>
              <div className="bo-stat"><span><b>{money(t.estimate)}</b>Estimated Cost</span></div>
              <div className="bo-stat"><span><b className={t.bookingCost > t.estimate ? "bo-neg" : undefined}>{money(t.bookingCost)}</b>Actual Cost</span></div>
              <div className="bo-stat"><span><b className={t.employeeScore < 0 ? "bo-neg" : undefined}>{t.noticeDeadline ? minus(t.employeeScore) : "—"}</b>Notice Score</span></div>
            </div>
          </div>

          <div className="bo-tabs" role="tablist">
            {[["details", "Details"], ["approval", "Approval & Booking"], ["activity", `Activity (${activity.length})`]].map(([k, label]) => (
              <button key={k} className="bo-tab" role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>

          {tab === "details" && (
            <div role="tabpanel">
              <div style={{ paddingTop: 24 }}>
                <h3 className="bo-sec">Business Purpose</h3>
                <div className="bo-text">{t.purpose || "Not provided"}</div>
              </div>
              <div className="bo-cols">
                <section>
                  <h3 className="bo-sec">Employee</h3>
                  <dl className="bo-fields">
                    <dt>Name</dt><dd>{val(t.employee)}</dd>
                    <dt>Employee ID</dt><dd>{val(t.empid)}</dd>
                    <dt>Email</dt><dd>{val(t.employeeEmail)}</dd>
                    <dt>Designation</dt><dd>{val(t.designation)}</dd>
                    <dt>Category</dt><dd>{val(t.category)}</dd>
                    <dt>Department</dt><dd>{val(t.dept)}</dd>
                    <dt>Other Travellers</dt>
                    <dd>{t.coTravellers?.length ? <span className="bo-tag-list">{t.coTravellers.map((c) => <span key={c} className="bo-tag">{c}</span>)}</span> : empty}</dd>
                  </dl>
                </section>
                <section>
                  <h3 className="bo-sec">Journey</h3>
                  <dl className="bo-fields">
                    <dt>Journey Type</dt><dd>{val(t.journeyType)}{t.unplannedApproved ? ` · Approved: ${t.unplannedApproved}` : ""}</dd>
                    <dt>Booking Type</dt><dd>{val(t.bookingType)}</dd>
                    <dt>Departure</dt><dd>{fmtDate(t.outDate)}{t.outTime ? ` · ${t.outTime}` : ""}</dd>
                    <dt>Onward Mode</dt><dd>{modeText(t.outMode, t.outModeOther)}</dd>
                    {t.railEntitlement && <><dt>Rail Entitlement</dt><dd>{t.railEntitlement}</dd></>}
                    <dt>Return</dt>
                    <dd>
                      {t.returnRequired === "Yes"
                        ? `${t.returnFrom || t.to} → ${t.returnTo || t.from} · ${fmtDate(t.returnDate)}${t.returnTime ? ` · ${t.returnTime}` : ""}${t.returnMode ? ` · ${modeText(t.returnMode, t.returnModeOther)}` : ""}`
                        : "Not required"}
                    </dd>
                    <dt>Notice</dt>
                    <dd>
                      {t.noticeDeadline
                        ? <>Due by {fmtDue(t.noticeDeadline)} ({ruleText(t)}) · {t.noticeLateDays > 0 ? <span className="bo-neg">{days(t.noticeLateDays)} late · score {minus(t.employeeScore)}</span> : "on time"}</>
                        : "No notice rule for this mode"}
                    </dd>
                  </dl>
                </section>
              </div>
              <div className="bo-cols">
                <section>
                  <h3 className="bo-sec">Hotel</h3>
                  <dl className="bo-fields">
                    <dt>Hotel</dt><dd>{t.hotel === "Yes" ? "Required" : "Not required"}</dd>
                    {t.hotel === "Yes" && (
                      <>
                        <dt>City / Area</dt><dd>{val(t.hotelAddress)}</dd>
                        <dt>Check-In</dt><dd>{t.checkin ? fmtDate(t.checkin) : empty}</dd>
                        <dt>Check-Out</dt><dd>{t.checkout ? fmtDate(t.checkout) : empty}</dd>
                        <dt>Nights</dt><dd>{val(t.nights)}</dd>
                        <dt>Room Type</dt><dd>{val(t.room)}</dd>
                      </>
                    )}
                  </dl>
                </section>
                <section>
                  <h3 className="bo-sec">Cost</h3>
                  <dl className="bo-fields">
                    <dt>Estimated Cost</dt><dd>{money(t.estimate)}</dd>
                    <dt>Petty Cash</dt><dd>{t.pettyCash === "Yes" ? money(t.pettyCashAmount) : "Not required"}</dd>
                    <dt>Actual Cost</dt>
                    <dd>
                      {t.bookingCost != null ? (
                        <span className={t.bookingCost > t.estimate ? "bo-neg" : undefined}>
                          {money(t.bookingCost)}
                          {t.bookingCost !== t.estimate && ` (${t.bookingCost > t.estimate ? "+" : "−"}${money(Math.abs(t.bookingCost - t.estimate))})`}
                        </span>
                      ) : empty}
                    </dd>
                    <dt>Special Requirements</dt><dd style={{ whiteSpace: "pre-wrap" }}>{val(t.remarks)}</dd>
                  </dl>
                </section>
              </div>
              {t.eventName && (
                <div className="bo-cols">
                  <section>
                    <h3 className="bo-sec">Event</h3>
                    <dl className="bo-fields">
                      <dt>Event</dt><dd>{t.eventName}</dd>
                      <dt>Event Date</dt><dd>{t.eventDate ? fmtDate(t.eventDate) : empty}</dd>
                      <dt>Event Created</dt><dd>{t.eventCreatedAt ? fmtDateTime(t.eventCreatedAt) : empty}</dd>
                      <dt>Requested After</dt><dd>{t.eventLagDays == null ? empty : t.eventLagDays === 0 ? "Same day" : days(t.eventLagDays)}</dd>
                    </dl>
                  </section>
                </div>
              )}
            </div>
          )}

          {tab === "approval" && (
            <div role="tabpanel">
              {saved && <div className="bo-callout success"><b>Saved</b><div>{saved}</div></div>}
              {formOpen && (canDecide || canBook) && (
                <ActionForm
                  kind={canDecide ? "manager" : "admin"}
                  trip={t}
                  token={token}
                  onCancel={() => setFormOpen(false)}
                  onDone={(msg) => { setFormOpen(false); setSaved(msg); onChanged(); }}
                />
              )}
              <div className="bo-cols">
                <section>
                  <h3 className="bo-sec">Manager Approval</h3>
                  <dl className="bo-fields">
                    <dt>Approving Manager</dt><dd>{val(t.manager)}</dd>
                    <dt>Email</dt><dd>{val(t.managerEmail)}</dd>
                    <dt>Decision</dt><dd>{val(decision)}</dd>
                    {t.managerEscalatedAt && <><dt>Escalated</dt><dd className="bo-neg">{fmtDateTime(t.managerEscalatedAt)}</dd></>}
                    <dt>Remarks</dt><dd style={{ whiteSpace: "pre-wrap" }}>{val(t.managerRemarks)}</dd>
                  </dl>
                </section>
                <section>
                  <h3 className="bo-sec">Admin Booking</h3>
                  {t.adminDueAt ? (
                    <dl className="bo-fields">
                      <dt>Booking Due By</dt><dd>{fmtDateTime(t.adminDueAt)}</dd>
                      <dt>Booking</dt><dd>{b ? <><Pill tone={b.tone}>{b.word}</Pill>{b.note && <span className="bo-note">{b.note}</span>}</> : "Closed"}</dd>
                      <dt>Action</dt><dd>{val(adminDone)}</dd>
                      {t.adminEscalatedAt && <><dt>Escalated</dt><dd className="bo-neg">{fmtDateTime(t.adminEscalatedAt)}</dd></>}
                      <dt>Booking Details</dt><dd style={{ whiteSpace: "pre-wrap" }}>{val(t.bookingDetails)}</dd>
                      <dt>Attachments</dt>
                      <dd>
                        {files.length ? (
                          <span className="bo-tag-list">
                            {files.map((a) => <span key={a.url} className="bo-file"><a href={`${API}${a.url}`} target="_blank" rel="noreferrer">{a.name}</a></span>)}
                          </span>
                        ) : empty}
                      </dd>
                      <dt>Admin Remarks</dt><dd style={{ whiteSpace: "pre-wrap" }}>{val(t.adminRemarks)}</dd>
                    </dl>
                  ) : (
                    <p className="bo-help" style={{ fontSize: 14, margin: 0 }}>
                      {t.status === "Rejected by Manager" ? "Rejected by the manager, so it never reached Admin." : "Reaches Admin once the manager approves."}
                    </p>
                  )}
                </section>
              </div>
            </div>
          )}

          {tab === "activity" && (
            <div role="tabpanel" className="bo-activity">
              {activity.map((a, i) => (
                <div key={i}>
                  <span>
                    <b style={{ textTransform: "capitalize" }}>{a.action}</b> · {a.by_name || "System"}
                    {a.message && <span style={{ display: "block", whiteSpace: "pre-wrap", color: "var(--ink-muted)" }}>{a.message}</span>}
                  </span>
                  <span className="bo-entry-time">{fmtDateTime(a.at)}</span>
                </div>
              ))}
              {!activity.length && <div className="bo-help">No activity yet.</div>}
            </div>
          )}
        </article>
      </div>
    </>
  );
}

// Inline Approve / Reject (manager) or Book / Cancel (Admin) form.
function ActionForm({ kind, trip: t, token, onCancel, onDone }) {
  const [remarks, setRemarks] = useState("");
  const [bookingDetails, setBookingDetails] = useState("");
  const [bookingCost, setBookingCost] = useState("");
  const [attachments, setAttachments] = useState([]); // [{ name, url }]
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const addFiles = async (e) => {
    const chosen = Array.from(e.target.files || []);
    e.target.value = "";
    if (!chosen.length) return;
    setUploading(true);
    setError("");
    for (const file of chosen) {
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
    if (!r.ok) return setError(errorMessage(r, "Could not save"));
    onDone({
      approve: `${t.travel_id} approved and sent to Admin for booking.`,
      reject: `${t.travel_id} rejected. ${t.employee} has been told.`,
      booked: `${t.travel_id} marked booked. ${t.employee} has been sent the details.`,
      cancelled: `${t.travel_id} cancelled. ${t.employee} has been told.`,
    }[choice]);
  };

  const over = bookingCost !== "" && +bookingCost > +t.estimate;

  return (
    <div className="bo-form" style={{ background: "var(--surface)", borderColor: "var(--lime-600)" }}>
      <h3 className="bo-sec" style={{ margin: 0 }}>{kind === "manager" ? "Approve or Reject" : "Book or Cancel"} {t.travel_id}</h3>

      {t.noticeDeadline && (
        <div className={`bo-callout ${t.noticeLateDays > 0 ? "danger" : "success"}`} style={{ marginTop: 0 }}>
          <b>{t.noticeLateDays > 0 ? `Requested ${days(t.noticeLateDays)} late` : "Requested on time"}</b>
          <div>
            Should have been requested by {fmtDue(t.noticeDeadline)} ({ruleText(t)}); requested {fmtDateTime(t.createdAt)}
            {t.noticeLateDays > 0 && `. Late score ${minus(t.employeeScore)}.`}
          </div>
        </div>
      )}
      {t.eventName && (
        <div className="bo-callout info" style={{ marginTop: 0 }}>
          <b>Event: {t.eventName}</b>
          <div>
            Event created {fmtDateTime(t.eventCreatedAt)}; request raised {fmtDateTime(t.createdAt)}
            {" "}({t.eventLagDays === 0 ? "same day" : `${days(t.eventLagDays)} later`}).
          </div>
        </div>
      )}
      {kind === "admin" && t.adminDueAt && (
        <div className={`bo-callout ${t.adminDelayDays > 0 ? "danger" : "info"}`} style={{ marginTop: 0 }}>
          <b>Booking due by {fmtDateTime(t.adminDueAt)}</b>
          <div>
            {t.adminDelayDays > 0
              ? `${days(t.adminDelayDays)} late. ${t.shortNotice ? "Requested at short notice, so Admin is not scored." : `Admin score ${minus(t.adminScore)}.`}`
              : "Within the booking window."}
          </div>
        </div>
      )}

      {kind === "admin" && (
        <>
          <div className="bo-field">
            <label>Booking Details</label>
            <span className="bo-help">PNR, ticket or hotel confirmation. Details or an attachment are needed to mark it booked.</span>
            <textarea className="bo-input" rows={3} value={bookingDetails} onChange={(e) => setBookingDetails(e.target.value)} />
          </div>
          <div className="bo-field">
            <label>Booking Cost (₹)<span className="req">*</span></label>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <input className="bo-input" type="number" min="0" step="1" inputMode="decimal" placeholder="Actual amount spent"
                style={{ maxWidth: 220 }} value={bookingCost} onChange={(e) => setBookingCost(e.target.value)} />
              <span className="bo-help">
                Estimated {money(t.estimate)}
                {over && <b className="bo-neg"> · {money(bookingCost - t.estimate)} over</b>}
              </span>
            </div>
          </div>
          <div className="bo-field">
            <label>Attachments</label>
            <span className="bo-help">Tickets, hotel voucher. Up to 10 MB each.</span>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <label className="bo-upload" aria-disabled={uploading || busy}>
                <Icon name="plus" size={14} />{uploading ? "Uploading…" : "Add Files"}
                <input type="file" multiple hidden disabled={uploading || busy} onChange={addFiles}
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt" />
              </label>
              {attachments.map((a, i) => (
                <span key={a.url} className="bo-file">
                  <a href={`${API}${a.url}`} target="_blank" rel="noreferrer">{a.name}</a>
                  <button type="button" disabled={busy} aria-label={`Remove ${a.name}`} onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}>×</button>
                </span>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="bo-field">
        <label>Remarks</label>
        <span className="bo-help">{kind === "manager" ? "Needed to reject." : "Needed to cancel."}</span>
        <textarea className="bo-input" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>

      {error && <div className="bo-err">{error}</div>}

      <div className="bo-form-actions">
        {kind === "manager" ? (
          <>
            <button className="bo-primary" type="button" disabled={busy} onClick={() => submit("approve")}>Approve</button>
            <button className="bo-secondary bo-danger-btn" type="button" disabled={busy} onClick={() => submit("reject")}>Reject</button>
          </>
        ) : (
          <>
            <button className="bo-primary" type="button" disabled={busy || uploading} onClick={() => submit("booked")}>Mark Booked</button>
            <button className="bo-secondary bo-danger-btn" type="button" disabled={busy || uploading} onClick={() => submit("cancelled")}>Cancel Request</button>
          </>
        )}
        <button className="bo-secondary" type="button" disabled={busy} onClick={onCancel}>Close</button>
      </div>
    </div>
  );
}

// ── Scores ────────────────────────────────────────────────────────────────
function ScoresView({ scores, loading, error }) {
  const person = (r) => <>{r.name}<span className="bo-sub">{r.email}</span></>;
  const score = (r) => <span className={r.score < 0 ? "bo-neg" : undefined} style={{ fontWeight: 600 }}>{minus(r.score)}</span>;
  const table = (title, note, rows, cols) => (
    <section style={{ marginBottom: 28 }}>
      <div style={{ padding: "16px 24px 10px" }}>
        <h3 className="bo-sec" style={{ marginBottom: 4 }}>{title}</h3>
        <span className="bo-help">{note}</span>
      </div>
      <div className="bo-table-wrap">
        <table className="bo-table">
          <thead><tr>{cols.map(([h, , num]) => <th key={h} className={`bo-th ${num ? "bo-num" : ""}`}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.email || r.name} className="bo-row" style={{ cursor: "default" }}>
                {cols.map(([h, f, num]) => <td key={h} className={`bo-td ${num ? "bo-num" : ""}`}>{f(r)}</td>)}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={cols.length} className="bo-empty-row">No scores yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );

  let body;
  if (error) body = <div className="bo-empty-row" style={{ color: "var(--danger)" }}>{error}</div>;
  else if (loading && !scores) body = <div className="bo-empty-row">Loading scores…</div>;
  else if (!scores) body = null;
  else body = (
    <>
      {table(
        "Employees: Late Travel Requests",
        "−1 for each day a request is raised late. Flight, Train and Bus need 1 month's notice, Company Car 24 hours, Hired Car 12 hours. Own Vehicle and Other are not scored.",
        scores.employees,
        [["Employee", person], ["Requests", (r) => r.requests, true], ["Late Requests", (r) => r.lateRequests, true], ["Score", score, true]]
      )}
      {table(
        "Admin: Late Bookings",
        "−1 for each day tickets are arranged after the 2-day booking window, counted live while still pending. Short-notice requests are not scored.",
        scores.admins,
        [["Admin", person], ["Handled", (r) => r.handled, true], ["Late", (r) => r.late, true], ["Score", score, true]]
      )}
    </>
  );
  return <div className="bo-body">{body}</div>;
}
