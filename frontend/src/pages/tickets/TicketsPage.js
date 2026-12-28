import React, { useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import RaiseTicketForm from "./RaiseTicketForm";
import CcPicker from "./CcPicker";
import { UserContext } from "../../context/UserContext";
import { ticketScore, formatTurnaround, setOffDays } from "./ticketScore";
import TopBar, { useDismiss } from "../../bo/TopBar";
import Icon, { Caret } from "../../bo/icons";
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

// ── KPI chips (quick filters next to the title) ───────────────────────────
const KPIS = [
  { key: "all", label: "Total", tone: "", test: () => true },
  { key: "pending", label: "Pending", tone: "info", test: (t) => PENDING_STATUSES.includes(t.status) },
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
const FILTER_OPTION = Object.fromEntries(FILTER_GROUPS.flatMap((g) => g.options.map((o) => [o.key, { ...o, group: g.key }])));

// ── Group By menu ─────────────────────────────────────────────────────────
const GROUP_BYS = [
  { key: "timeliness", label: "Timeliness", value: (t) => timeliness(t).word },
  { key: "status", label: "Status", value: (t) => t.status },
  { key: "priority", label: "Priority", value: (t) => t.priority || "Not set" },
  { key: "category", label: "Category", value: (t) => t.category || "General" },
  { key: "raisedBy", label: "Raised By", value: (t) => t.raised_by_name, adminOnly: true },
  { key: "month", label: "Raised Month", value: (t) => `${MONTHS[new Date(t.createdAt).getMonth()]} ${new Date(t.createdAt).getFullYear()}` },
];

const BLANK_VIEW = { kpi: "all", filters: [], search: [], groupBy: "" };

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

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

  // List view state — kept while a record is open so the breadcrumb returns
  // to the same search, page and grouping.
  const [view, setView] = useState(BLANK_VIEW);
  const [sort, setSort] = useState(null); // { key, dir: 1 | -1 }
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(80);
  const [selected, setSelected] = useState(() => new Set());
  const [collapsed, setCollapsed] = useState(() => new Set());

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

  // Reset paging and ticks whenever the result set changes shape.
  useEffect(() => { setPage(0); setSelected(new Set()); }, [view, mineOnly]);

  const rows = useMemo(() => {
    const kpi = KPIS.find((k) => k.key === view.kpi) || KPIS[0];
    const byGroup = {};
    view.filters.forEach((f) => { const o = FILTER_OPTION[f]; if (o) (byGroup[o.group] = byGroup[o.group] || []).push(o.test); });
    const match = (t) => {
      if (!kpi.test(t)) return false;
      if (!Object.values(byGroup).every((tests) => tests.some((fn) => fn(t)))) return false;
      return view.search.every(({ field, value }) => {
        const q = value.toLowerCase();
        if (field === "raisedBy") return (t.raised_by_name || "").toLowerCase().includes(q);
        return [t.ticket_id, t.title, t.description, t.raised_by_name, (t.cc || []).join(" ")]
          .some((v) => String(v || "").toLowerCase().includes(q));
      });
    };
    const list = tickets.filter(match);
    if (!sort) {
      return list.map((t) => ({ t, k: defaultKey(t) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1]).map(({ t }) => t);
    }
    const col = COLUMNS.find((c) => c.key === sort.key);
    return [...list].sort((a, b) => {
      const x = col.sortValue(a), y = col.sortValue(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [tickets, view, sort]);

  const counts = useMemo(
    () => Object.fromEntries(KPIS.map((k) => [k.key, tickets.filter(k.test).length])),
    [tickets]
  );

  const columns = COLUMNS.filter((c) => !c.adminOnly || adminView);

  // ── Record page ────────────────────────────────────────────────────────
  const goList = () => setParams({});
  const openRecord = (id) => setParams({ ticket: id });

  if (isNew) {
    return (
      <Frame mineOnly={mineOnly}>
        <div className="bo-panel" style={{ gap: 14 }}>
          <div className="bo-prow" style={{ minHeight: 32 }}>
            <h1 className="bo-h1">
              <button type="button" className="bo-crumb" onClick={goList} style={crumbBtn}>{listName}</button>{" "}
              <span className="bo-crumb-sep">/</span> New
            </h1>
          </div>
          <div className="bo-prow bo-prow-actions"><div /><span /><span /></div>
        </div>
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
  const grouping = GROUP_BYS.find((g) => g.key === view.groupBy && (!g.adminOnly || adminView));
  const pageRows = grouping ? rows : rows.slice(page * perPage, page * perPage + perPage);
  const pageIds = pageRows.map((t) => t._id);
  const allTicked = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s);
    if (allTicked) pageIds.forEach((id) => n.delete(id)); else pageIds.forEach((id) => n.add(id));
    return n;
  });

  const exportSelected = () => {
    const chosen = rows.filter((t) => selected.has(t._id));
    const head = ["Ticket", "Title", "Description", "Priority", "Category", "Status", "Timeliness", "Score", "Raised By", "Raised At", "Action Needed By", "Done On"];
    const lines = chosen.map((t) => {
      const tl = timeliness(t);
      return [t.ticket_id, t.title, t.description, t.priority, t.category || "General", t.status, tl.word, tl.score ?? "",
        t.raised_by_name, fmtDateTime(t.createdAt), t.plan_time ? fmtDateTime(t.plan_date) : fmtDate(t.plan_date), fmtDateTime(t.done_date)].map(csvCell).join(",");
    });
    const blob = new Blob(["\ufeff" + [head.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tickets-${istDay(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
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

  const from = rows.length ? page * perPage + 1 : 0;
  const to = Math.min(rows.length, (page + 1) * perPage);
  const lastPage = Math.max(0, Math.ceil(rows.length / perPage) - 1);

  const onSort = (key) => setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));

  const renderRow = (t) => (
    <tr key={t._id} className={`bo-row${selected.has(t._id) ? " bo-sel" : ""}`} onClick={() => openRecord(t._id)}>
      <td className="bo-td" onClick={(e) => e.stopPropagation()}>
        <input className="bo-cb" type="checkbox" checked={selected.has(t._id)} onChange={() => toggle(t._id)} aria-label={`Select ${t.ticket_id}`} />
      </td>
      {columns.map((c) => <td key={c.key} className={`bo-td ${c.className || ""}`}>{c.cell(t)}</td>)}
    </tr>
  );

  let body;
  if (loading) {
    body = <tr><td colSpan={columns.length + 1} className="bo-empty-row">Loading tickets…</td></tr>;
  } else if (loadError) {
    body = <tr><td colSpan={columns.length + 1} className="bo-empty-row" style={{ color: "var(--danger)" }}>{loadError}</td></tr>;
  } else if (!rows.length) {
    body = <tr><td colSpan={columns.length + 1} className="bo-empty-row">{tickets.length ? "No tickets match this search." : "No tickets yet."}</td></tr>;
  } else if (grouping) {
    const groups = [];
    const index = {};
    rows.forEach((t) => {
      const g = grouping.value(t);
      if (!(g in index)) { index[g] = groups.length; groups.push({ name: g, items: [] }); }
      groups[index[g]].items.push(t);
    });
    body = (
      <>
        {groups.map((g) => {
          const shut = collapsed.has(g.name);
          return (
            <React.Fragment key={g.name}>
              <tr className="bo-grp" onClick={() => setCollapsed((s) => { const n = new Set(s); shut ? n.delete(g.name) : n.add(g.name); return n; })}>
                <td colSpan={columns.length + 1}>
                  <Icon name={shut ? "right" : "down"} size={14} />{g.name} <span>({g.items.length})</span>
                </td>
              </tr>
              {!shut && g.items.map(renderRow)}
            </React.Fragment>
          );
        })}
        <tr className="bo-tot"><td colSpan={columns.length + 1}>Total {rows.length}</td></tr>
      </>
    );
  } else {
    body = pageRows.map(renderRow);
  }

  return (
    <Frame mineOnly={mineOnly}>
      <div className="bo-panel">
        <div className="bo-prow bo-prow-title">
          <div className="bo-title-left">
            <h1 className="bo-h1">{listName}</h1>
            <div className="bo-kpis" role="group" aria-label="Quick filters">
              {KPIS.map((k) => (
                <button
                  key={k.key}
                  type="button"
                  className={`bo-kpi ${counts[k.key] ? k.tone : "muted"}`}
                  aria-pressed={view.kpi === k.key && k.key !== "all"}
                  onClick={() => setView((v) => ({ ...v, kpi: v.kpi === k.key ? "all" : k.key }))}
                >
                  <b>{counts[k.key] ?? 0}</b>{k.label}
                </button>
              ))}
            </div>
          </div>
          <button className="bo-btn" type="button" onClick={() => { setView(BLANK_VIEW); setSort(null); }}>
            <Icon name="reset" />Reset Filters
          </button>
        </div>

        <div className="bo-prow bo-prow-search">
          <SearchBox view={view} setView={setView} adminView={adminView} />
          <div className="bo-segs" role="group" aria-label="Search panel">
            <FiltersMenu view={view} setView={setView} />
            <GroupByMenu view={view} setView={setView} adminView={adminView} />
            <FavoritesMenu view={view} setView={setView} storageKey={`bo.favorites.${mineOnly ? "myTickets" : "tickets"}.${user.email}`} />
          </div>
        </div>

        <div className="bo-prow bo-prow-actions">
          {selected.size ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="bo-selcount"><strong>{selected.size}</strong> selected</span>
              <ActionMenu
                items={[
                  { label: "Export", onClick: exportSelected },
                  ...(isAdmin ? [{ label: "Delete", onClick: deleteSelected, danger: true }] : []),
                ]}
              />
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8 }}>
              <button className="bo-primary" type="button" onClick={() => setParams({ new: "1" })}>
                <Icon name="plus" size={14} strokeWidth={3} />Raise Ticket
              </button>
            </div>
          )}
          <span />
          <div>
            {!grouping && (
              <span className="bo-pager">
                <select className="bo-select" aria-label="Records per page" value={perPage} onChange={(e) => { setPerPage(+e.target.value); setPage(0); }}>
                  <option value={80}>80</option>
                  <option value={200}>200</option>
                </select>
                <span className="bo-pager-count">{from}–{to} / {rows.length}</span>
                <span className="bo-join">
                  <button className="bo-icon-btn" type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="prev" size={16} strokeWidth={2.5} /></button>
                  <button className="bo-icon-btn" type="button" aria-label="Next page" disabled={page >= lastPage} onClick={() => setPage((p) => p + 1)}><Icon name="next" size={16} strokeWidth={2.5} /></button>
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="bo-body">
        <div className="bo-table-wrap">
          <table className="bo-table">
            <thead>
              <tr>
                <th className="bo-th" style={{ width: 36 }}>
                  <input className="bo-cb" type="checkbox" checked={allTicked} onChange={toggleAll} aria-label="Select all" />
                </th>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    className={`bo-th ${c.num ? "bo-num" : ""}`}
                    data-sort
                    aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                    onClick={() => onSort(c.key)}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{body}</tbody>
          </table>
        </div>
      </div>
    </Frame>
  );
}

const crumbBtn = { border: 0, background: "none", padding: 0, font: "inherit", cursor: "pointer" };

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

const Pill = ({ tone, children }) => <span className={`bo-pill ${tone || ""}`}>{children}</span>;
const DateCell = ({ date, time }) =>
  date ? <>{date}{time && <span className="bo-sub">{time}</span>}</> : <span className="bo-dash">—</span>;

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

// ── Search box with facets ────────────────────────────────────────────────
function SearchBox({ view, setView, adminView }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);

  const kpi = KPIS.find((k) => k.key === view.kpi);
  const facets = [];
  if (kpi && kpi.key !== "all") facets.push({ id: "kpi", icon: "filter", label: kpi.label, remove: (v) => ({ ...v, kpi: "all" }) });
  FILTER_GROUPS.forEach((g) => {
    const on = g.options.filter((o) => view.filters.includes(o.key));
    if (on.length) facets.push({
      id: `f-${g.key}`, icon: "filter", label: on.map((o) => o.label).join(" or "),
      remove: (v) => ({ ...v, filters: v.filters.filter((f) => FILTER_OPTION[f]?.group !== g.key) }),
    });
  });
  view.search.forEach((s, i) => facets.push({
    id: `s-${i}`, icon: "search", label: `${s.field === "raisedBy" ? "Raised By" : "Ticket"}: ${s.value}`,
    remove: (v) => ({ ...v, search: v.search.filter((_, j) => j !== i) }),
  }));
  const grp = GROUP_BYS.find((g) => g.key === view.groupBy);
  if (grp) facets.push({ id: "g", icon: "groupBy", label: grp.label, remove: (v) => ({ ...v, groupBy: "" }) });

  const options = [{ field: "all", label: "Ticket" }, ...(adminView ? [{ field: "raisedBy", label: "Raised By" }] : [])];
  const add = (field) => {
    const value = text.trim();
    if (!value) return;
    setView((v) => ({ ...v, search: [...v.search, { field, value }] }));
    setText("");
    setOpen(false);
  };

  return (
    <label className="bo-search" ref={ref}>
      <Icon name="search" />
      {facets.map((f) => (
        <span className="bo-facet" key={f.id}>
          <span className="bo-facet-ic"><Icon name={f.icon} size={12} /></span>
          {f.label}
          <button type="button" aria-label={`Remove ${f.label}`} onClick={(e) => { e.preventDefault(); setView(f.remove); }}>×</button>
        </span>
      ))}
      <input
        type="search"
        value={text}
        placeholder={facets.length ? "" : adminView ? "Search ticket, title, description, raised by…" : "Search ticket, title, description…"}
        aria-label="Search"
        onChange={(e) => { setText(e.target.value); setOpen(!!e.target.value.trim()); }}
        onFocus={() => setOpen(!!text.trim())}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); add("all"); }
          if (e.key === "Backspace" && !text && facets.length) setView(facets[facets.length - 1].remove);
        }}
      />
      {open && text.trim() && (
        <div className="bo-suggest" role="listbox">
          {options.map((o) => (
            <button key={o.field} type="button" className="bo-dd-item" onClick={(e) => { e.preventDefault(); add(o.field); }}>
              Search <b>{o.label}</b> for: <b>{text.trim()}</b>
            </button>
          ))}
        </div>
      )}
    </label>
  );
}

function MenuButton({ icon, label, children, iconStroke }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  return (
    <div className="bo-dd-wrap" ref={ref}>
      <button className="bo-seg" type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name={icon} size={14} strokeWidth={iconStroke || 2} />{label}<Caret />
      </button>
      {open && <div className="bo-dd" role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function FiltersMenu({ view, setView }) {
  const toggle = (key) => setView((v) => ({
    ...v, filters: v.filters.includes(key) ? v.filters.filter((f) => f !== key) : [...v.filters, key],
  }));
  return (
    <MenuButton icon="filter" label="Filters">
      {() => FILTER_GROUPS.map((g, i) => (
        <React.Fragment key={g.key}>
          {i > 0 && <div className="bo-dd-sep" />}
          {g.options.map((o) => (
            <button key={o.key} type="button" className="bo-dd-item" role="menuitemcheckbox"
              aria-checked={view.filters.includes(o.key)} onClick={() => toggle(o.key)}>
              {o.label}
            </button>
          ))}
        </React.Fragment>
      ))}
    </MenuButton>
  );
}

function GroupByMenu({ view, setView, adminView }) {
  return (
    <MenuButton icon="groupBy" label="Group By" iconStroke={3}>
      {(close) => GROUP_BYS.filter((g) => !g.adminOnly || adminView).map((g) => (
        <button key={g.key} type="button" className="bo-dd-item" role="menuitemradio"
          aria-checked={view.groupBy === g.key}
          onClick={() => { setView((v) => ({ ...v, groupBy: v.groupBy === g.key ? "" : g.key })); close(); }}>
          {g.label}
        </button>
      ))}
    </MenuButton>
  );
}

// Saved searches, kept in this browser per person.
function FavoritesMenu({ view, setView, storageKey }) {
  const [favs, setFavs] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storageKey)) || []; } catch { return []; }
  });
  const [name, setName] = useState("");
  const save = (list) => { setFavs(list); localStorage.setItem(storageKey, JSON.stringify(list)); };

  return (
    <MenuButton icon="star" label="Favorites">
      {(close) => (
        <>
          {favs.map((f, i) => (
            <div key={f.name} style={{ display: "flex", alignItems: "center" }}>
              <button type="button" className="bo-dd-item" onClick={() => { setView({ ...BLANK_VIEW, ...f.view }); close(); }}>{f.name}</button>
              <button type="button" aria-label={`Delete ${f.name}`} onClick={() => save(favs.filter((_, j) => j !== i))}
                style={{ border: 0, background: "none", cursor: "pointer", color: "var(--ink-muted)", padding: "0 14px", fontSize: 16 }}>×</button>
            </div>
          ))}
          {favs.length > 0 && <div className="bo-dd-sep" />}
          <div className="bo-dd-head">Save Current Search</div>
          <form className="bo-dd-input" onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return;
            save([...favs.filter((f) => f.name !== n), { name: n, view }]);
            setName("");
            close();
          }}>
            <input className="bo-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Favorite name" />
            <button className="bo-primary" type="submit" disabled={!name.trim()}>Save</button>
          </form>
        </>
      )}
    </MenuButton>
  );
}

function ActionMenu({ items, label = "Action" }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  if (!items.length) return null;
  return (
    <div className="bo-dd-wrap" ref={ref}>
      <button className="bo-seg solo" type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}<Caret />
      </button>
      {open && (
        <div className="bo-dd" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" className="bo-dd-item" role="menuitem"
              style={it.danger ? { color: "var(--danger)" } : undefined}
              onClick={() => { setOpen(false); it.onClick(); }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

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
    <div className="bo-panel" style={{ gap: 14 }}>
      <div className="bo-prow" style={{ minHeight: 32, gap: 14 }}>
        <span className="bo-rec-pager" role="group" aria-label="Record pager">
          <button type="button" aria-label="Previous record" disabled={!position || position.index === 0} onClick={onPrev}><Icon name="prev" size={16} strokeWidth={2.5} /></button>
          <span>{position ? `${position.index + 1}/${position.total}` : "—"}</span>
          <button type="button" aria-label="Next record" disabled={!position || position.index >= position.total - 1} onClick={onNext}><Icon name="next" size={16} strokeWidth={2.5} /></button>
        </span>
        <h1 className="bo-h1" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          <button type="button" className="bo-crumb" onClick={onBack} style={crumbBtn}>{listName}</button>{" "}
          <span className="bo-crumb-sep">/</span> {ticket ? ticket.ticket_id : "Ticket"}
        </h1>
      </div>
      <div className="bo-prow bo-prow-actions">{actions}</div>
    </div>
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
            {isAdmin && <ActionMenuSeg items={[{ label: "Delete", onClick: deleteTicket, danger: true }]} />}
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

// The Action button joined to Print in the record panel.
function ActionMenuSeg({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  return (
    <div className="bo-dd-wrap" ref={ref}>
      <button className="bo-seg" type="button" style={{ height: 28 }} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Action<Caret />
      </button>
      {open && (
        <div className="bo-dd" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" className="bo-dd-item" role="menuitem"
              style={it.danger ? { color: "var(--danger)" } : undefined}
              onClick={() => { setOpen(false); it.onClick(); }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
