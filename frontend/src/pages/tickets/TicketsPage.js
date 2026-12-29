import React, { useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import RaiseTicketForm from "./RaiseTicketForm";
import CcPicker from "./CcPicker";
import { UserContext } from "../../context/UserContext";
import { ticketScore, formatTurnaround, setOffDays } from "./ticketScore";
import TopBar from "../../bo/TopBar";
import Icon from "../../bo/icons";
import {
  Pill, DateCell, filterRows, includesText, sortRows, useListState, ListPanel, ListTable, ActionMenu, RecordPanel, downloadCsv,
} from "../../bo/ListKit";
import "../../bo/bo.css";

// Tickets, built on the Brisk Olive norm (ListPageTemplate + FormPageTemplate):
//   /tickets            list: control panel (KPI chips, search with facets,
//                       Filters / Group By / Favorites, pager) + lime table
//   /tickets?ticket=ID  record page (the "Open ticket in portal" email link)
//   /tickets?new=1      new ticket
// /tickets/my is the same page limited to the tickets you raised.

const API = process.env.REACT_APP_API_URL || "http://localhost:3003";

const PENDING_STATUSES = ["Open", "In Progress"];
const DONE_STATUSES = ["Resolved", "Closed"];
// Statuses the assignee can set from the update box (also reopens a closed
// ticket); closing goes through Close Ticket, which asks what was done.
const ASSIGNEE_STATUSES = ["Open", "In Progress"];
const PRIORITY_RANK = { Critical: 0, Medium: 1, Low: 2 };
const PRIORITY_TONE = { Critical: "danger", Medium: "info", Low: "" };
const STATUS_TONE = { Open: "info", "In Progress": "warning", Resolved: "success", Closed: "success" };
const ROLE_TONE = { Assignee: "info", Requester: "warning", CC: "" };

// Full ticket access — must match isTicketAdmin in backend/routes/ticketRoutes.js.
const TICKET_ADMIN_EMAIL = "admin@briskolive.com";
const PORTAL_ADMIN_EMAIL = "software.developer@briskolive.com";
const FULL_ACCESS_ROLES = ["admin", "management"];

// ── Formats: 13 Nov 2026 · 07:00 · real minus ─────────────────────────────
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return `${String(x.getDate()).padStart(2, "0")} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};
const fmtTime = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
};
const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : "");
const minus = (n) => (n < 0 ? `−${Math.abs(n)}` : String(n));
const planTime = (t) => (t.plan_date && t.plan_time ? fmtTime(t.plan_date) : "");
const istDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const withDesignation = (name, designation) => (designation ? `${name}, ${designation}` : name);

// Timeliness, as the norm's five general statuses for anything with a due
// date (Done / Not Yet Due / Due / Overdue), with the score beside it.
function timeliness(t) {
  const { label, score } = ticketScore(t);
  if (DONE_STATUSES.includes(t.status)) {
    if (label === "Closed Late") return { key: "late", word: "Done", tone: "success", note: `Late · ${minus(score)}`, score };
    if (label === "Closed (In Time)") return { key: "inTime", word: "Done", tone: "success", note: "In time", score };
    return { key: "done", word: "Done", tone: "success", note: "", score: null };
  }
  if (label === "Overdue") return { key: "overdue", word: "Overdue", tone: "danger", note: minus(score), score };
  if (!t.plan_date || istDay(t.plan_date) <= istDay(new Date())) return { key: "due", word: "Due", tone: "info", note: "", score: null };
  return { key: "notDue", word: "Not Yet Due", tone: "", note: "", score: null };
}

// Default order: Overdue (most late first) → Due → Not yet due (soonest
// first) → Done (newest first).
function defaultKey(t) {
  if (!PENDING_STATUSES.includes(t.status)) return [3, -new Date(t.createdAt)];
  const { label, score } = ticketScore(t);
  if (label === "Overdue") return [0, score];
  if (!t.plan_date) return [1, +new Date(t.createdAt)];
  return [istDay(t.plan_date) <= istDay(new Date()) ? 1 : 2, +new Date(t.plan_date)];
}

const byDefaultKey = (a, b) => { const x = defaultKey(a), y = defaultKey(b); return x[0] - y[0] || x[1] - y[1]; };

// ── KPI chips (quick filters next to the title) ───────────────────────────
const KPIS = [
  { key: "all", label: "Total", tone: "", test: () => true },
  // Pending = open and not yet overdue, so each open ticket is in exactly one chip.
  { key: "pending", label: "Pending", tone: "info", test: (t) => PENDING_STATUSES.includes(t.status) && timeliness(t).key !== "overdue" },
  { key: "overdue", label: "Overdue", tone: "danger", test: (t) => timeliness(t).key === "overdue" },
  { key: "inTime", label: "Closed In Time", tone: "success", test: (t) => timeliness(t).key === "inTime" },
  { key: "late", label: "Closed Late", tone: "warning", test: (t) => timeliness(t).key === "late" },
];

// ── Filters menu: options in a group are OR'd, groups are AND'd ───────────
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const FILTER_GROUPS = [
  {
    key: "status", label: "Status", options: [
      { key: "open", label: "Open", test: (t) => t.status === "Open" },
      { key: "progress", label: "In Progress", test: (t) => t.status === "In Progress" },
      { key: "closed", label: "Closed", test: (t) => DONE_STATUSES.includes(t.status) },
    ],
  },
  {
    key: "priority", label: "Priority", options: [
      { key: "critical", label: "Critical", test: (t) => t.priority === "Critical" },
      { key: "medium", label: "Medium", test: (t) => t.priority === "Medium" },
      { key: "low", label: "Low", test: (t) => t.priority === "Low" },
    ],
  },
  {
    key: "category", label: "Category", options: [
      { key: "stationery", label: "Stationery", test: (t) => t.category === "Stationery" },
      { key: "general", label: "General", test: (t) => t.category !== "Stationery" },
    ],
  },
  {
    key: "raised", label: "Raised", options: [
      { key: "today", label: "Raised Today", test: (t) => new Date(t.createdAt) >= startOfDay(new Date()) },
      { key: "week", label: "Raised Last 7 Days", test: (t) => new Date(t.createdAt) >= startOfDay(Date.now() - 6 * 864e5) },
      { key: "month", label: "Raised This Month", test: (t) => { const d = new Date(t.createdAt), n = new Date(); return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth(); } },
      { key: "lastMonth", label: "Raised Last Month", test: (t) => { const d = new Date(t.createdAt), n = new Date(); const m = new Date(n.getFullYear(), n.getMonth() - 1, 1); return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth(); } },
    ],
  },
];

// ── Group By menu ─────────────────────────────────────────────────────────
const GROUP_BYS = [
  { key: "timeliness", label: "Timeliness", value: (t) => timeliness(t).word },
  { key: "status", label: "Status", value: (t) => t.status },
  { key: "priority", label: "Priority", value: (t) => t.priority || "Not set" },
  { key: "category", label: "Category", value: (t) => t.category || "General" },
  { key: "raisedBy", label: "Raised By", value: (t) => t.raised_by_name, adminOnly: true },
  { key: "month", label: "Raised Month", value: (t) => `${MONTHS[new Date(t.createdAt).getMonth()]} ${new Date(t.createdAt).getFullYear()}` },
];

const searchMatch = (t, field, q) =>
  field === "raisedBy"
    ? includesText(q, t.raised_by_name)
    : includesText(q, t.ticket_id, t.title, t.description, t.raised_by_name, (t.cc || []).join(" "));

export default function TicketsPage({ mineOnly = false }) {
  const { user, token } = useContext(UserContext);
  const isAdmin =
    user.email === TICKET_ADMIN_EMAIL || user.email === PORTAL_ADMIN_EMAIL || FULL_ACCESS_ROLES.includes(user.role);
  const adminView = isAdmin && !mineOnly;
  const listName = mineOnly ? "My Tickets" : "Tickets";

  const [params, setParams] = useSearchParams();
  const recordId = params.get("ticket");
  const isNew = params.get("new") === "1";

  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const list = useListState([mineOnly]);
  const { view, sort, selected, setSelected } = list;

  const authHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  const fetchTickets = async () => {
    try {
      const res = await fetch(`${API}/api/tickets${mineOnly ? "?mine=true" : ""}`, { headers: authHeaders });
      const data = await res.json();
      if (data.success) {
        // The admin's week-offs / holidays / leave (HR-Forms) — set before the
        // tickets so every score skips them.
        setOffDays(data.offDays);
        setTickets(data.data);
        setLoadError("");
      } else {
        setLoadError(data.message || "Could not load tickets");
      }
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mineOnly]);

  const columns = COLUMNS.filter((c) => !c.adminOnly || adminView);
  const groupBys = GROUP_BYS.filter((g) => !g.adminOnly || adminView);

  const rows = useMemo(
    () => sortRows(filterRows(tickets, view, { kpis: KPIS, filterGroups: FILTER_GROUPS, searchMatch }), sort, COLUMNS, byDefaultKey),
    [tickets, view, sort]
  );

  const counts = useMemo(
    () => Object.fromEntries(KPIS.map((k) => [k.key, tickets.filter(k.test).length])),
    [tickets]
  );

  // ── Record page ────────────────────────────────────────────────────────
  const goList = () => setParams({});
  const openRecord = (id) => setParams({ ticket: id });

  if (isNew) {
    return (
      <Frame mineOnly={mineOnly}>
        <RecordPanel listName={listName} onBack={goList} recordName="New" />
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <RaiseTicketForm
              onSave={(t) => { fetchTickets().then(() => setParams(t?._id ? { ticket: t._id } : {})); }}
              onCancel={goList}
            />
          </article>
        </div>
      </Frame>
    );
  }

  if (recordId) {
    const ticket = tickets.find((t) => t._id === recordId) || null;
    const index = rows.findIndex((t) => t._id === recordId);
    return (
      <Frame mineOnly={mineOnly}>
        <TicketRecord
          ticket={ticket}
          loading={loading}
          listName={listName}
          isAdmin={isAdmin}
          authHeaders={authHeaders}
          position={index >= 0 ? { index, total: rows.length } : null}
          onPrev={() => index > 0 && openRecord(rows[index - 1]._id)}
          onNext={() => index >= 0 && index < rows.length - 1 && openRecord(rows[index + 1]._id)}
          onBack={goList}
          onChanged={fetchTickets}
          onDeleted={() => { fetchTickets(); goList(); }}
        />
      </Frame>
    );
  }

  // ── List page ──────────────────────────────────────────────────────────
  const grouping = groupBys.find((g) => g.key === view.groupBy);

  const exportSelected = () => {
    const chosen = rows.filter((t) => selected.has(t._id));
    downloadCsv(
      `tickets-${istDay(new Date())}.csv`,
      ["Ticket", "Title", "Description", "Priority", "Category", "Status", "Timeliness", "Score", "Raised By", "Raised At", "Action Needed By", "Done On"],
      chosen.map((t) => {
        const tl = timeliness(t);
        return [t.ticket_id, t.title, t.description, t.priority, t.category || "General", t.status, tl.word, tl.score ?? "",
          t.raised_by_name, fmtDateTime(t.createdAt), t.plan_time ? fmtDateTime(t.plan_date) : fmtDate(t.plan_date), fmtDateTime(t.done_date)];
      })
    );
  };

  const deleteSelected = async () => {
    const ids = [...selected];
    if (!window.confirm(`Delete ${ids.length} ticket${ids.length === 1 ? "" : "s"}? This can't be undone.`)) return;
    for (const id of ids) {
      await fetch(`${API}/api/tickets/${id}`, { method: "DELETE", headers: authHeaders }).catch(() => {});
    }
    setSelected(new Set());
    fetchTickets();
  };

  return (
    <Frame mineOnly={mineOnly}>
      <ListPanel
        title={listName}
        kpis={KPIS}
        counts={counts}
        list={list}
        filterGroups={FILTER_GROUPS}
        groupBys={groupBys}
        searchFields={[{ field: "all", label: "Ticket" }, ...(adminView ? [{ field: "raisedBy", label: "Raised By" }] : [])]}
        searchPlaceholder={adminView ? "Search ticket, title, description, raised by…" : "Search ticket, title, description…"}
        favoritesKey={`bo.favorites.${mineOnly ? "myTickets" : "tickets"}.${user.email}`}
        primary={
          <button className="bo-primary" type="button" onClick={() => setParams({ new: "1" })}>
            <Icon name="plus" size={14} strokeWidth={3} />Raise Ticket
          </button>
        }
        actions={[
          { label: "Export", onClick: exportSelected },
          ...(isAdmin ? [{ label: "Delete", onClick: deleteSelected, danger: true }] : []),
        ]}
        total={rows.length}
        grouping={grouping}
      />
      <ListTable
        list={list}
        rows={rows}
        columns={columns}
        grouping={grouping}
        onOpen={(t) => openRecord(t._id)}
        rowLabel={(t) => t.ticket_id}
        loading={loading}
        loadingText="Loading tickets…"
        error={loadError}
        emptyText={tickets.length ? "No tickets match this search." : "No tickets yet."}
      />
    </Frame>
  );
}


// Sidebar is global; this is the lime top bar with the module's sub-menus.
function Frame({ mineOnly, children }) {
  return (
    <div className="bo bo-page">
      <TopBar
        menus={[
          { label: "All Tickets", to: "/tickets", active: !mineOnly },
          { label: "My Tickets", to: "/tickets/my", active: mineOnly },
        ]}
      />
      {children}
    </div>
  );
}


// Table columns. Numbers and dates right-aligned; the first column bold.
const COLUMNS = [
  {
    key: "ticket", label: "Ticket",
    sortValue: (t) => parseInt(String(t.ticket_id || "").replace(/\D/g, ""), 10) || 0,
    cell: (t) => <span className="bo-strong">{t.ticket_id}</span>,
  },
  {
    key: "title", label: "Title", className: "bo-wrap",
    sortValue: (t) => (t.title || "").toLowerCase(),
    cell: (t) => (
      <>
        <span style={{ color: "var(--ink-body)" }}>{t.title}</span>
        <span className="bo-sub bo-clamp">{t.description}</span>
      </>
    ),
  },
  {
    key: "priority", label: "Priority",
    sortValue: (t) => PRIORITY_RANK[t.priority] ?? 9,
    cell: (t) => (
      <>
        <Pill tone={PRIORITY_TONE[t.priority]}>{t.priority}</Pill>
        {t.category === "Stationery" && <> <Pill tone="teal">Stationery</Pill></>}
      </>
    ),
  },
  {
    key: "raisedBy", label: "Raised By", adminOnly: true,
    sortValue: (t) => (t.raised_by_name || "").toLowerCase(),
    cell: (t) => <>{t.raised_by_name}{t.raised_by_designation && <span className="bo-sub">{t.raised_by_designation}</span>}</>,
  },
  {
    key: "raisedAt", label: "Raised At", num: true, className: "bo-num",
    sortValue: (t) => +new Date(t.createdAt),
    cell: (t) => <DateCell date={fmtDate(t.createdAt)} time={fmtTime(t.createdAt)} />,
  },
  {
    key: "plan", label: "Action Needed By", num: true, className: "bo-num",
    sortValue: (t) => (t.plan_date ? +new Date(t.plan_date) : Infinity),
    cell: (t) => <DateCell date={fmtDate(t.plan_date)} time={planTime(t)} />,
  },
  {
    key: "status", label: "Status",
    sortValue: (t) => ["Open", "In Progress", "Resolved", "Closed"].indexOf(t.status),
    cell: (t) => <Pill tone={STATUS_TONE[t.status]}>{t.status}</Pill>,
  },
  {
    key: "timeliness", label: "Timeliness",
    sortValue: (t) => defaultKey(t)[0] * 1e15 + defaultKey(t)[1],
    cell: (t) => {
      const tl = timeliness(t);
      return <><Pill tone={tl.tone}>{tl.word}</Pill>{tl.note && <span className="bo-note">{tl.note}</span>}</>;
    },
  },
];


// ── Record page (FormPageTemplate) ────────────────────────────────────────
function TicketRecord({ ticket, loading, listName, isAdmin, authHeaders, position, onPrev, onNext, onBack, onChanged, onDeleted }) {
  const [tab, setTab] = useState("details");
  const [closingOpen, setClosingOpen] = useState(false);

  // Update form
  const [status, setStatus] = useState("");
  const [remark, setRemark] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState({ text: "", ok: true });

  // Close form
  const [workDone, setWorkDone] = useState("");
  const [delayReason, setDelayReason] = useState("");
  const [closeRemark, setCloseRemark] = useState("");
  const [closeCc, setCloseCc] = useState([]);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState("");

  const id = ticket?._id;
  useEffect(() => {
    setTab("details"); setClosingOpen(false);
    setStatus(""); setRemark(""); setNotice({ text: "", ok: true });
    setWorkDone(""); setDelayReason(""); setCloseRemark(""); setCloseCc([]); setCloseError("");
  }, [id]);

  const panel = (actions) => (
    <RecordPanel position={position} onPrev={onPrev} onNext={onNext} listName={listName} onBack={onBack}
      recordName={ticket ? ticket.ticket_id : "Ticket"}>
      {actions}
    </RecordPanel>
  );

  if (!ticket) {
    return (
      <>
        {panel(<><div /><span /><span /></>)}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>
              {loading ? "Loading ticket…" : "This ticket isn't available to you. Only the person who raised it and the ticket admins can open it."}
            </p>
          </article>
        </div>
      </>
    );
  }

  const isPending = PENDING_STATUSES.includes(ticket.status);
  const tl = timeliness(ticket);
  const updates = ticket.updates || [];
  const closeLate = !!ticket.plan_date && new Date() > new Date(ticket.plan_date);
  const canClose = !!workDone.trim() && (!closeLate || !!delayReason.trim());
  const stage = DONE_STATUSES.includes(ticket.status) ? "Closed" : ticket.status;

  const sendUpdate = async () => {
    if (!status && !remark.trim()) return;
    setSending(true);
    setNotice({ text: "", ok: true });
    try {
      const res = await fetch(`${API}/api/tickets/${ticket._id}/updates`, {
        method: "POST", headers: authHeaders, body: JSON.stringify({ status, remark: remark.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setStatus(""); setRemark("");
        setNotice({ text: "Update added and emailed to everyone on the ticket.", ok: true });
        onChanged();
      } else {
        setNotice({ text: data.message || "Could not add the update", ok: false });
      }
    } catch (err) {
      setNotice({ text: err.message, ok: false });
    } finally {
      setSending(false);
    }
  };

  const confirmClose = async () => {
    setClosing(true);
    setCloseError("");
    try {
      const res = await fetch(`${API}/api/tickets/${ticket._id}/updates`, {
        method: "POST", headers: authHeaders,
        body: JSON.stringify({
          status: "Closed",
          remark: closeRemark.trim(),
          work_done: workDone.trim(),
          delay_reason: closeLate ? delayReason.trim() : "",
          cc: closeCc.map((c) => c.email),
        }),
      });
      const data = await res.json();
      if (data.success) { setClosingOpen(false); onChanged(); } else setCloseError(data.message || "Could not close the ticket");
    } catch (err) {
      setCloseError(err.message);
    } finally {
      setClosing(false);
    }
  };

  const deleteTicket = async () => {
    if (!window.confirm(`Delete ${ticket.ticket_id}? This can't be undone.`)) return;
    const res = await fetch(`${API}/api/tickets/${ticket._id}`, { method: "DELETE", headers: authHeaders }).catch(() => null);
    if (res?.ok) onDeleted(); else alert("Could not delete the ticket");
  };

  const empty = <span className="bo-empty">Not provided</span>;
  const attachmentHref = ticket.attachment_link || (ticket.attachment_file_url ? `${API}${ticket.attachment_file_url}` : "");

  return (
    <>
      {panel(
        <>
          <div>
            {isAdmin && isPending && (
              <button className="bo-primary" type="button" onClick={() => { setClosingOpen(true); setTab("remarks"); }}>Close Ticket</button>
            )}
          </div>
          <div className="bo-segs">
            <button className="bo-seg" type="button" style={{ height: 28 }} onClick={() => window.print()}>Print</button>
            {isAdmin && <ActionMenu seg items={[{ label: "Delete", onClick: deleteTicket, danger: true }]} />}
          </div>
          <span />
        </>
      )}

      <div className="bo-sheet-ground">
        <article className="bo-sheet">
          <div className="bo-stagebar">
            <div className="bo-stages">
              {["Open", "In Progress", "Closed"].map((s) => (
                <span key={s} className="bo-stage" aria-current={stage === s ? "step" : undefined}>{s}</span>
              ))}
            </div>
            <span><Pill tone={tl.tone}>{tl.word}</Pill>{tl.note && <span className="bo-note">{tl.note}</span>}</span>
          </div>

          <div className="bo-rec-head">
            <div style={{ minWidth: 0, flex: "1 1 360px" }}>
              <h2 className="bo-rec-name">{ticket.title}</h2>
              <div className="bo-rec-sub">
                {ticket.ticket_id} · Raised by {withDesignation(ticket.raised_by_name, ticket.raised_by_designation)}
              </div>
              <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                <Pill tone={PRIORITY_TONE[ticket.priority]}>{ticket.priority}</Pill>
                {ticket.category === "Stationery" && <Pill tone="teal">Stationery</Pill>}
                <Pill tone={STATUS_TONE[ticket.status]}>{ticket.status}</Pill>
              </span>
            </div>
            <div className="bo-stats">
              <div className="bo-stat"><span><b>{fmtDate(ticket.plan_date) || "—"}</b>Action Needed By{planTime(ticket) && ` · ${planTime(ticket)}`}</span></div>
              <div className="bo-stat"><span><b>{fmtDate(ticket.createdAt)}</b>Raised · {fmtTime(ticket.createdAt)}</span></div>
              <div className="bo-stat"><span><b>{ticket.done_date ? fmtDate(ticket.done_date) : "—"}</b>Done On</span></div>
              <div className="bo-stat"><span><b className={tl.score < 0 ? "bo-neg" : undefined}>{tl.score == null ? "—" : minus(tl.score)}</b>Score</span></div>
            </div>
          </div>

          <div className="bo-tabs" role="tablist">
            {[["details", "Details"], ["remarks", `Status & Remarks (${updates.length})`], ["activity", "Activity"]].map(([k, label]) => (
              <button key={k} className="bo-tab" role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>

          {tab === "details" && (
            <div role="tabpanel">
              <div style={{ paddingTop: 24 }}>
                <h3 className="bo-sec">Description</h3>
                <div className="bo-text">{ticket.description}</div>
                {ticket.short_notice_reason && (
                  <div className="bo-callout"><b>Short notice reason</b><div className="bo-text" style={{ fontSize: 14 }}>{ticket.short_notice_reason}</div></div>
                )}
              </div>
              <div className="bo-cols">
                <section>
                  <h3 className="bo-sec">Request</h3>
                  <dl className="bo-fields">
                    <dt>Raised By</dt><dd>{withDesignation(ticket.raised_by_name, ticket.raised_by_designation)}</dd>
                    <dt>Raised At</dt><dd>{fmtDateTime(ticket.createdAt)}</dd>
                    <dt>Category</dt><dd>{ticket.category || "General"}</dd>
                    <dt>Priority</dt><dd>{ticket.priority}</dd>
                    <dt>Attachment</dt>
                    <dd>{attachmentHref ? <a href={attachmentHref} target="_blank" rel="noreferrer">{ticket.attachment_file_name || "View attachment"}</a> : empty}</dd>
                  </dl>
                </section>
                <section>
                  <h3 className="bo-sec">Handling</h3>
                  <dl className="bo-fields">
                    <dt>Assigned To</dt><dd>{withDesignation(ticket.assigned_to_name || "Admin", ticket.assigned_to_designation)}</dd>
                    <dt>Action Needed By</dt><dd>{ticket.plan_date ? (ticket.plan_time ? fmtDateTime(ticket.plan_date) : fmtDate(ticket.plan_date)) : empty}</dd>
                    <dt>Done On</dt><dd>{ticket.done_date ? fmtDateTime(ticket.done_date) : empty}</dd>
                    <dt>Turnaround</dt><dd>{ticket.done_date ? formatTurnaround(ticket.createdAt, ticket.done_date) : empty}</dd>
                    <dt>CC</dt>
                    <dd>{ticket.cc?.length ? <span className="bo-tag-list">{ticket.cc.map((e) => <span key={e} className="bo-tag">{e}</span>)}</span> : empty}</dd>
                  </dl>
                </section>
              </div>
            </div>
          )}

          {tab === "remarks" && (
            <div role="tabpanel">
              {closingOpen && isAdmin && isPending && (
                <div className="bo-form" style={{ background: "var(--surface)", borderColor: "var(--lime-600)" }}>
                  <h3 className="bo-sec" style={{ margin: 0 }}>Close {ticket.ticket_id}</h3>
                  <div className="bo-field">
                    <label>What Was Done<span className="req">*</span></label>
                    <textarea className="bo-input" rows={3} value={workDone} onChange={(e) => setWorkDone(e.target.value)}
                      placeholder="e.g. Vehicle UP14MT5548, a hydra and a forklift were provided" />
                  </div>
                  {closeLate && (
                    <div className="bo-field">
                      <label>Reason for Delay<span className="req">*</span></label>
                      <span className="bo-help">This ticket is past its Action Needed By time ({fmtDateTime(ticket.plan_date)}).</span>
                      <textarea className="bo-input" rows={2} value={delayReason} onChange={(e) => setDelayReason(e.target.value)} placeholder="Why it took longer" />
                    </div>
                  )}
                  <div className="bo-field">
                    <label>Remark</label>
                    <textarea className="bo-input" rows={2} value={closeRemark} onChange={(e) => setCloseRemark(e.target.value)} placeholder="A note for the person who raised this" />
                  </div>
                  <CcPicker value={closeCc} onChange={setCloseCc} label="Add CC on Closing" hint="They get the closing email and every later email on this ticket." />
                  {closeError && <div className="bo-err">{closeError}</div>}
                  <div className="bo-form-actions">
                    <button className="bo-primary" type="button" onClick={confirmClose} disabled={closing || !canClose}>{closing ? "Closing…" : "Close Ticket"}</button>
                    <button className="bo-secondary" type="button" onClick={() => setClosingOpen(false)} disabled={closing}>Cancel</button>
                  </div>
                </div>
              )}

              <div className="bo-thread">
                {updates.length === 0 && ticket.remarks && (
                  <div className="bo-entry">
                    <div className="bo-entry-who">Assignee remarks</div>
                    <div className="bo-text">{ticket.remarks}</div>
                  </div>
                )}
                {updates.length === 0 && !ticket.remarks && <div className="bo-help" style={{ fontSize: 14 }}>No remarks yet.</div>}
                {updates.map((u) => (
                  <div key={u._id} className="bo-entry">
                    <div className="bo-entry-head">
                      <span className="bo-entry-who">
                        {u.author_name}
                        {u.author_designation && <span className="bo-entry-meta"> · {u.author_designation}</span>}
                        <Pill tone={ROLE_TONE[u.author_role]}>{u.author_role}</Pill>
                      </span>
                      <span className="bo-entry-time">{fmtDateTime(u.created_at)}</span>
                    </div>
                    {u.status && <div className="bo-entry-label">Status changed to <Pill tone={STATUS_TONE[u.status]}>{u.status}</Pill></div>}
                    {u.work_done && <><div className="bo-entry-label">What was done</div><div className="bo-text">{u.work_done}</div></>}
                    {u.delay_reason && <><div className="bo-entry-label">Reason for delay</div><div className="bo-text">{u.delay_reason}</div></>}
                    {u.remark && <div className="bo-text" style={{ marginTop: 8 }}>{u.remark}</div>}
                  </div>
                ))}
              </div>

              <div className="bo-form">
                <div className="bo-field">
                  <label>Add an Update</label>
                  <span className="bo-help">
                    {isAdmin
                      ? "Change the status and/or add a remark. It's emailed to everyone on this ticket, in the same email thread."
                      : "Add a remark or response. It's emailed to everyone on this ticket, in the same email thread."}
                  </span>
                </div>
                {isAdmin && (
                  <select className="bo-input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
                    <option value="">Keep status ({ticket.status})</option>
                    {ASSIGNEE_STATUSES.filter((s) => s !== ticket.status).map((s) => <option key={s} value={s}>Change to {s}</option>)}
                  </select>
                )}
                <textarea className="bo-input" rows={3} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Write a remark" aria-label="Remark" />
                <div className="bo-form-actions">
                  <button className="bo-primary" type="button" onClick={sendUpdate} disabled={sending || (!status && !remark.trim())}>
                    {sending ? "Saving…" : "Add Update"}
                  </button>
                  {notice.text && <span className={notice.ok ? "bo-ok" : "bo-err"}>{notice.text}</span>}
                </div>
              </div>
            </div>
          )}

          {tab === "activity" && (
            <div role="tabpanel" className="bo-activity">
              {(ticket.activity || []).map((a, i) => (
                <div key={i}>
                  <span><b>{a.author_name}</b>: {a.message}</span>
                  <span className="bo-entry-time">{fmtDateTime(a.created_at)}</span>
                </div>
              ))}
              {!(ticket.activity || []).length && <div className="bo-help">No activity yet.</div>}
            </div>
          )}
        </article>
      </div>
    </>
  );
}

