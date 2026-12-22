import React, { useContext, useEffect, useMemo, useState } from "react";
import Navbar, { NavbarButton } from "../../components/navbar";
import Modal from "../../components/Modal";
import RaiseTicketForm from "./RaiseTicketForm";
import CcPicker from "./CcPicker";
import { UserContext } from "../../context/UserContext";
import { ticketScore, formatTurnaround, setOffDays } from "./ticketScore";
import {
  StatCards, FilterBar, SearchInput, FilterSelect, DateRangeFilter, ResultCount,
  matchesSearch, inDateRange, uniqueValues,
} from "../../components/ListControls";

const API = process.env.REACT_APP_API_URL || "http://localhost:3003";

const PRIORITY_COLORS = {
  Low: { background: "#E5E7EB", color: "#374151" },
  Medium: { background: "#DBEAFE", color: "#1E40AF" },
  Critical: { background: "#FEE2E2", color: "#DC2626" },
};

const STATUS_COLORS = {
  Open: { background: "#DBEAFE", color: "#1E40AF" },
  "In Progress": { background: "#FEF3C7", color: "#92400E" },
  Resolved: { background: "#D1FAE5", color: "#065F46" },
  Closed: { background: "#E5E7EB", color: "#374151" },
};

const PENDING_STATUSES = ["Open", "In Progress"];
const DONE_STATUSES = ["Resolved", "Closed"];
const PRIORITIES = ["Low", "Medium", "Critical"];
const STATIONERY_BADGE = { background: "#EDE9FE", color: "#6D28D9" };

// Summary cards double as quick filters. "all" (every ticket) is the default
// view; "pending" is the old Pending tab.
const QUICK_FILTERS = {
  all: () => true,
  pending: (t) => PENDING_STATUSES.includes(t.status),
  open: (t) => t.status === "Open",
  inProgress: (t) => t.status === "In Progress",
  done: (t) => DONE_STATUSES.includes(t.status),
  overdue: (t) => ticketScore(t).label === "Overdue",
  inTime: (t) => ticketScore(t).label === "Closed (In Time)",
  late: (t) => ticketScore(t).label === "Closed Late",
};

// "07 Dec 2026" / "07 Dec 2026, 8:48 pm" — dd mmm yyyy everywhere on this page.
// Built by hand: some browsers' en-GB "short" month gives "Sept".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d) => {
  if (!d) return "—";
  const x = new Date(d);
  return `${String(x.getDate()).padStart(2, "0")} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};
const fmtDateTime = (d) =>
  d
    ? `${fmtDate(d)}, ${new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}`
    : "—";

// Action Needed By, plus the time when the raiser picked one (older tickets are date-only).
const formatPlan = (t) => {
  if (!t.plan_date) return "—";
  return t.plan_time ? fmtDateTime(t.plan_date) : fmtDate(t.plan_date);
};

const SCORE_COLORS = {
  "Closed (In Time)": { background: "#D1FAE5", color: "#065F46" },
  "Closed Late": { background: "#FFEDD5", color: "#9A3412" },
  Overdue: { background: "#FEE2E2", color: "#991B1B" },
};

// Pastel row tint per legend status (table only). Open tickets still within
// their date have no score yet and stay white. The accent is a left border
// on the row's first cell (box-shadow on a <tr> isn't drawn by Chrome).
const ROW_TINTS = {
  "Closed (In Time)": { background: "#DCFCE7", accent: "#4ADE80" },
  Overdue: { background: "#FEE2E2", accent: "#F87171" },
  "Closed Late": { background: "#FFEDD5", accent: "#FB923C" },
};
const rowTint = (t) => ROW_TINTS[ticketScore(t).label];

// Table order: Overdue (most late first) → Due (open, Action Needed By is
// today / already passed but not yet a working day late, or no date) → Not
// yet due (soonest first) → Closed (newest first). Days compared in IST.
const istDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
function sortKey(t) {
  if (!PENDING_STATUSES.includes(t.status)) return [3, -new Date(t.createdAt)];
  const { label, score } = ticketScore(t);
  if (label === "Overdue") return [0, score];
  if (!t.plan_date) return [1, +new Date(t.createdAt)];
  const plan = +new Date(t.plan_date);
  return [istDay(t.plan_date) <= istDay(new Date()) ? 1 : 2, plan];
}

function ScoreBadge({ ticket }) {
  const { label, score } = ticketScore(ticket);
  const colors = SCORE_COLORS[label] || STATUS_COLORS[label] || STATUS_COLORS.Closed;
  return <span style={{ ...badge, ...colors, whiteSpace: "nowrap" }}>{label}{score !== null ? `; ${score}` : ""}</span>;
}

const ASSIGNEE_STATUSES = ["Open", "In Progress", "Closed"];
const withDesignation = (name, designation) => (designation ? `${name} (${designation})` : name);

// Full ticket access — the fixed ticket mailbox, the portal admin, and
// anyone HR-Forms reports as Admin or Management. Must match isTicketAdmin
// in backend/routes/ticketRoutes.js.
const TICKET_ADMIN_EMAIL = "admin@briskolive.com";
const PORTAL_ADMIN_EMAIL = "software.developer@briskolive.com";
const FULL_ACCESS_ROLES = ["admin", "management"];

export default function TicketsPage({ mineOnly = false }) {
  const { user, token } = useContext(UserContext);
  const isAdmin =
    user.email === TICKET_ADMIN_EMAIL ||
    user.email === PORTAL_ADMIN_EMAIL ||
    FULL_ACCESS_ROLES.includes(user.role);
  const showAdminColumns = isAdmin && !mineOnly;

  const [tickets, setTickets] = useState([]);
  const [quick, setQuick] = useState("all"); // key of QUICK_FILTERS
  const [search, setSearch] = useState("");
  const [priorityF, setPriorityF] = useState("all");
  const [raisedByF, setRaisedByF] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  // ?ticket=<id> (the "Open ticket in portal" button in ticket emails) opens
  // that ticket straight away.
  const [selectedId, setSelectedId] = useState(() => new URLSearchParams(window.location.search).get("ticket"));
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const [closeTicketId, setCloseTicketId] = useState(null);
  const [closeRemarks, setCloseRemarks] = useState("");
  const [closeWorkDone, setCloseWorkDone] = useState("");
  const [closeDelayReason, setCloseDelayReason] = useState("");
  const [closeCc, setCloseCc] = useState([]);
  const [closing, setClosing] = useState(false);

  const [updateStatus, setUpdateStatus] = useState("");
  const [updateRemark, setUpdateRemark] = useState("");
  const [sendingUpdate, setSendingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState("");

  const authHeaders = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`,
  };

  const fetchTickets = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/tickets${mineOnly ? "?mine=true" : ""}`, {
        headers: authHeaders,
      });
      const data = await res.json();

      if (data.success) {
        // The admin's week-offs / holidays / leave (HR-Forms) — set before the
        // tickets so every score below skips them.
        setOffDays(data.offDays);
        setTickets(data.data);
      }
    } catch (err) {
      console.error("Fetch tickets error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => {
    const c = {};
    Object.entries(QUICK_FILTERS).forEach(([k, fn]) => { c[k] = tickets.filter(fn).length; });
    return c;
  }, [tickets]);

  const statCards = [
    // Just the cards that matter; Open / In Progress / Closed are still
    // reachable via the Pending card and the Status & Score column.
    { key: "all", label: "Total", value: counts.all, accent: "#6B7280" },
    { key: "pending", label: "Pending", value: counts.pending, accent: "#2563EB", sub: "Open + In Progress" },
    { key: "overdue", label: "Overdue", value: counts.overdue, accent: "#DC2626", sub: "Open past Action Needed By" },
    { key: "inTime", label: "Closed (In Time)", value: counts.inTime, accent: "#059669" },
    { key: "late", label: "Closed Late", value: counts.late, accent: "#991B1B" },
  ];

  const raisedByOptions = useMemo(() => uniqueValues(tickets, "raised_by_name"), [tickets]);

  const filteredTickets = useMemo(() => {
    const quickFn = QUICK_FILTERS[quick] || QUICK_FILTERS.all;
    return tickets
      .filter((t) =>
        quickFn(t) &&
        (priorityF === "all" || t.priority === priorityF) &&
        (raisedByF === "all" || t.raised_by_name === raisedByF) &&
        inDateRange(t.createdAt, dateFrom, dateTo) &&
        matchesSearch(search, t.ticket_id, t.title, t.description, t.raised_by_name, t.assigned_to_name, (t.cc || []).join(" "))
      )
      .map((t) => ({ t, k: sortKey(t) }))
      .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1])
      .map(({ t }) => t);
  }, [tickets, quick, priorityF, raisedByF, dateFrom, dateTo, search]);

  const anyFilter = quick !== "all" || !!search || priorityF !== "all" || raisedByF !== "all" || !!dateFrom || !!dateTo;
  const clearFilters = () => {
    setQuick("all");
    setSearch("");
    setPriorityF("all");
    setRaisedByF("all");
    setDateFrom("");
    setDateTo("");
  };

  const selectedTicket = tickets.find((t) => t._id === selectedId) || null;
  const closeTicket = tickets.find((t) => t._id === closeTicketId) || null;
  // Closing after the Action Needed By time needs a reason (the backend checks too).
  const closeLate = !!closeTicket?.plan_date && new Date() > new Date(closeTicket.plan_date);
  const canClose = !!closeWorkDone.trim() && (!closeLate || !!closeDelayReason.trim());

  useEffect(() => {
    setUpdateStatus("");
    setUpdateRemark("");
    setUpdateNotice("");
  }, [selectedId]);

  const openCloseConfirm = (ticket) => {
    setSelectedId(null);
    setCloseRemarks("");
    setCloseWorkDone("");
    setCloseDelayReason("");
    setCloseCc([]);
    setCloseTicketId(ticket._id);
  };

  const handleConfirmClose = async () => {
    if (!closeTicket) return;
    setClosing(true);

    try {
      const res = await fetch(`${API}/api/tickets/${closeTicket._id}/updates`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          status: "Closed",
          remark: closeRemarks.trim(),
          work_done: closeWorkDone.trim(),
          delay_reason: closeLate ? closeDelayReason.trim() : "",
          cc: closeCc.map((c) => c.email),
        }),
      });

      const data = await res.json();

      if (data.success) {
        setCloseTicketId(null);
        fetchTickets();
      } else {
        alert(data.message);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setClosing(false);
    }
  };

  // Status + Remark — anyone on the ticket can add a remark; only the
  // assignee side (admins) can change the status. Emailed into the thread.
  const handleSendUpdate = async () => {
    if (!selectedTicket || (!updateStatus && !updateRemark.trim())) return;
    setSendingUpdate(true);
    setUpdateNotice("");

    try {
      const res = await fetch(`${API}/api/tickets/${selectedTicket._id}/updates`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ status: updateStatus, remark: updateRemark.trim() }),
      });

      const data = await res.json();

      if (data.success) {
        setUpdateStatus("");
        setUpdateRemark("");
        setUpdateNotice("Update added and emailed to everyone on the ticket.");
        fetchTickets();
      } else {
        setUpdateNotice(data.message || "Failed to add update");
      }
    } catch (err) {
      setUpdateNotice(err.message);
    } finally {
      setSendingUpdate(false);
    }
  };

  return (
    <div style={{ paddingTop: 56 }}>
      <Navbar
        title={mineOnly ? "My Tickets" : "Tickets"}
        subtitle={mineOnly ? "Tickets you've raised" : (isAdmin ? "Manage all raised tickets" : "Your raised tickets")}
        breadcrumb={[{ label: mineOnly ? "My Tickets" : "Tickets" }]}
        actions={<NavbarButton onClick={() => setRaiseOpen(true)} icon="+" label="Raise Ticket" />}
      />

      <div className="rw-page" style={{ maxWidth: 1200 }}>
        {/* ── Summary cards (quick filters) ── */}
        <StatCards cards={statCards} active={quick} onSelect={setQuick} />

        {/* ── Filters ── */}
        <FilterBar onClear={clearFilters} showClear={anyFilter}>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={showAdminColumns ? "Search ticket ID, title, description, raiser, CC…" : "Search ticket ID, title, description, CC…"}
          />
          <FilterSelect value={priorityF} onChange={setPriorityF} allLabel="All Priorities" options={PRIORITIES} />
          {showAdminColumns && (
            <FilterSelect value={raisedByF} onChange={setRaisedByF} allLabel="Raised by: Anyone" options={raisedByOptions} />
          )}
          <DateRangeFilter
            label="Raised"
            from={dateFrom}
            to={dateTo}
            onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
          />
        </FilterBar>

        {loading
          ? <div style={{ color: "#6B7280", marginBottom: 10 }}>Loading...</div>
          : <ResultCount shown={filteredTickets.length} total={tickets.length} noun="tickets" />}

        {/* ── Table ── */}
        <div style={tableWrap}>
          <div className="rw-table-wrap">
            {/* Raised To (always Admin) hides on laptops, Raised At and the
                View button on tablets (the whole row opens the ticket); on
                phones each row becomes a card (rw-stack-table). */}
            <table className="rw-stack-table" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: "#F9FAFB" }}>
                  <TH className="rw-col-md">Raised At</TH>
                  <TH>Priority</TH>
                  <TH className="rw-col-lg">Raised To</TH>
                  <TH>Description</TH>
                  <TH>Action Needed By</TH>
                  <TH>Status &amp; Score</TH>
                  {showAdminColumns && <TH>Raised By</TH>}
                  {showAdminColumns && <TH>Action</TH>}
                  <TH className="rw-col-md">View</TH>
                </tr>
              </thead>
              <tbody>
                {filteredTickets.map((ticket) => (
                  <tr key={ticket._id} style={{ ...row, background: rowTint(ticket)?.background }}>
                    <td className="rw-col-md" data-label="Raised At" style={{ ...cell, borderLeft: `4px solid ${rowTint(ticket)?.accent || "transparent"}` }} onClick={() => setSelectedId(ticket._id)}>
                      {fmtDateTime(ticket.createdAt)}
                    </td>
                    <td data-label="Priority" style={cell} onClick={() => setSelectedId(ticket._id)}>
                      <span style={{ ...badge, ...(PRIORITY_COLORS[ticket.priority] || {}) }}>{ticket.priority}</span>
                      {ticket.category === "Stationery" && <span style={{ ...badge, ...STATIONERY_BADGE, marginLeft: 4 }}>Stationery</span>}
                    </td>
                    <td className="rw-col-lg" data-label="Raised To" style={cell} onClick={() => setSelectedId(ticket._id)}>
                      {ticket.assigned_to_name || "Admin"}
                    </td>
                    <td data-label="Description" style={{ ...cell, ...descCell }} onClick={() => setSelectedId(ticket._id)} title={ticket.description}>
                      <b style={{ color: "#1976d2", fontWeight: 600 }}>{ticket.ticket_id}</b> · {ticket.description}
                    </td>
                    <td data-label="Action Needed By" style={{ ...cell, whiteSpace: "nowrap" }} onClick={() => setSelectedId(ticket._id)}>
                      {formatPlan(ticket)}
                    </td>
                    <td data-label="Status & Score" style={cell} onClick={() => setSelectedId(ticket._id)}>
                      <ScoreBadge ticket={ticket} />
                    </td>
                    {showAdminColumns && (
                      <td data-label="Raised By" style={cell} onClick={() => setSelectedId(ticket._id)}>
                        {ticket.raised_by_name}
                      </td>
                    )}
                    {showAdminColumns && (
                      <td data-label="Action" style={cell}>
                        {PENDING_STATUSES.includes(ticket.status) ? (
                          <button style={closeBtn} onClick={() => openCloseConfirm(ticket)}>
                            Close?
                          </button>
                        ) : (
                          <span style={{ ...badge, ...(STATUS_COLORS.Closed) }}>Closed</span>
                        )}
                      </td>
                    )}
                    <td className="rw-col-md" style={{ ...cell, cursor: "default" }}>
                      <button style={viewBtn} onClick={() => setSelectedId(ticket._id)}>
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!loading && filteredTickets.length === 0 && (
            <div style={{ color: "#6B7280", textAlign: "center", padding: 40 }}>
              {tickets.length ? "No tickets match the filters." : "No tickets found."}
            </div>
          )}
        </div>
      </div>

      <Modal open={!!selectedTicket} onClose={() => setSelectedId(null)} maxWidth={900}>
        {selectedTicket && (
          <TicketDetail
            ticket={selectedTicket}
            isAdmin={isAdmin}
            onCloseRequest={() => openCloseConfirm(selectedTicket)}
            updateStatus={updateStatus}
            setUpdateStatus={setUpdateStatus}
            updateRemark={updateRemark}
            setUpdateRemark={setUpdateRemark}
            onSendUpdate={handleSendUpdate}
            sendingUpdate={sendingUpdate}
            updateNotice={updateNotice}
          />
        )}
      </Modal>

      <Modal open={raiseOpen} onClose={() => setRaiseOpen(false)} maxWidth={720}>
        <RaiseTicketForm
          onSave={() => { setRaiseOpen(false); fetchTickets(); }}
          onCancel={() => setRaiseOpen(false)}
        />
      </Modal>

      <Modal open={!!closeTicket} onClose={() => setCloseTicketId(null)} maxWidth={520}>
        {closeTicket && (
          <div style={{ padding: "24px clamp(16px, 5vw, 24px)" }}>
            <h3 style={{ margin: "0 0 4px", overflowWrap: "anywhere" }}>Close ticket {closeTicket.ticket_id}?</h3>
            <p style={{ margin: "0 0 14px", color: "#6B7280", fontSize: 13 }}>{closeTicket.title}</p>

            <label style={labelStyle}>What was done *</label>
            <textarea
              value={closeWorkDone}
              onChange={(e) => setCloseWorkDone(e.target.value)}
              rows={3}
              placeholder="e.g. Vehicle UP14MT5548, a hydra and a forklift were provided..."
              style={{ ...inputStyle, resize: "vertical", marginBottom: 12 }}
            />

            {closeLate && (
              <>
                <label style={labelStyle}>Reason for delay *</label>
                <div style={{ fontSize: 12, color: "#9A3412", marginBottom: 6 }}>
                  This ticket is past its Action Needed By time ({formatPlan(closeTicket)}).
                </div>
                <textarea
                  value={closeDelayReason}
                  onChange={(e) => setCloseDelayReason(e.target.value)}
                  rows={2}
                  placeholder="Why it took longer..."
                  style={{ ...inputStyle, resize: "vertical", marginBottom: 12 }}
                />
              </>
            )}

            <label style={labelStyle}>Remark (optional)</label>
            <textarea
              value={closeRemarks}
              onChange={(e) => setCloseRemarks(e.target.value)}
              rows={3}
              placeholder="Add a note for the person who raised this..."
              style={{ ...inputStyle, resize: "vertical" }}
            />

            <CcPicker
              value={closeCc}
              onChange={setCloseCc}
              label="Add CC on closing (optional)"
              hint="They'll be CC'd on the closing email, and kept in CC for this ticket going forward."
            />

            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <button style={saveBtn} onClick={handleConfirmClose} disabled={closing || !canClose}>
                {closing ? "Closing..." : "Yes, close"}
              </button>
              <button style={cancelBtn} onClick={() => setCloseTicketId(null)} disabled={closing}>
                No, cancel
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function TicketDetail({ ticket, isAdmin, onCloseRequest, updateStatus, setUpdateStatus, updateRemark, setUpdateRemark, onSendUpdate, sendingUpdate, updateNotice }) {
  const isPending = PENDING_STATUSES.includes(ticket.status);
  const updates = ticket.updates || [];

  return (
    <div style={body}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4, flexWrap: "wrap" }}>
        <span style={ticketIdStyle}>{ticket.ticket_id}</span>
        <span style={{ ...badge, ...(PRIORITY_COLORS[ticket.priority] || {}) }}>{ticket.priority}</span>
        {ticket.category === "Stationery" && <span style={{ ...badge, ...STATIONERY_BADGE }}>Stationery</span>}
        <span style={{ ...badge, ...(STATUS_COLORS[ticket.status] || {}) }}>{ticket.status}</span>
        {/* Only when it adds something (Overdue / Closed (In Time) / Closed
            Late + score) — otherwise it would just repeat the status. */}
        {ticketScore(ticket).label !== ticket.status && <ScoreBadge ticket={ticket} />}
      </div>
      <h3 style={titleStyle}>{ticket.title}</h3>
      <div style={descriptionBox}>{ticket.description}</div>
      {/* Set on tickets raised by HR-Forms (e.g. Joining Kit) with less than
          24 hours' notice — why the notice was short. */}
      {ticket.short_notice_reason && (
        <div style={{ ...descriptionBox, background: "#FFFBEB", border: "1px solid #FDE68A" }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#92400E", marginBottom: 4 }}>Short notice reason</div>
          {ticket.short_notice_reason}
        </div>
      )}

      {/* Details: small label above each value, so they scan easily. */}
      <div style={detailGrid}>
        <Detail label="Raised by" value={withDesignation(ticket.raised_by_name, ticket.raised_by_designation)} />
        <Detail label="Assigned to" value={withDesignation(ticket.assigned_to_name || "Admin", ticket.assigned_to_designation)} />
        <Detail label="Raised at" value={fmtDateTime(ticket.createdAt)} />
        <Detail label="Action needed by" value={formatPlan(ticket)} />
        <Detail
          label="Done on"
          value={ticket.done_date ? fmtDateTime(ticket.done_date) : "—"}
          sub={ticket.done_date ? formatTurnaround(ticket.createdAt, ticket.done_date) : ""}
        />
        {(ticket.attachment_link || ticket.attachment_file_url) && (
          <Detail
            label="Attachment"
            value={
              <a href={ticket.attachment_link || `${API}${ticket.attachment_file_url}`} target="_blank" rel="noreferrer">
                {ticket.attachment_file_name ? ticket.attachment_file_name : "View attachment"}
              </a>
            }
          />
        )}
      </div>

      {ticket.cc?.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={detailLabel}>CC</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
            {ticket.cc.map((e) => <span key={e} style={ccTag}>{e}</span>)}
          </div>
        </div>
      )}

      {isAdmin && isPending && (
        <div style={{ marginBottom: 16 }}>
          <button style={closeBtn} onClick={onCloseRequest}>
            Close this ticket
          </button>
        </div>
      )}

      {/* ── Status & Remarks thread (1-to-many) ── */}
      <div style={sectionHeading}>Status &amp; Remarks</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
        {updates.length === 0 && ticket.remarks && (
          <div style={threadEntry("Assignee")}>
            <div style={threadWho}>Assignee remarks</div>
            <div style={threadText}>{ticket.remarks}</div>
          </div>
        )}
        {updates.length === 0 && !ticket.remarks && (
          <div style={{ fontSize: 14, color: "#9CA3AF" }}>No remarks yet.</div>
        )}
        {updates.map((u) => (
          <div key={u._id} style={threadEntry(u.author_role)}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
              <span style={threadWho}>
                {u.author_name}
                {u.author_designation && <span style={threadMeta}> · {u.author_designation}</span>}
                <span style={roleTag(u.author_role)}>{u.author_role === "Assignee" ? "Assignee" : u.author_role === "Requester" ? "Requester" : "CC"}</span>
              </span>
              <span style={{ ...activityTime, fontSize: 12 }}>{fmtDateTime(u.created_at)}</span>
            </div>
            {u.status && (
              <div style={{ marginTop: 8, fontSize: 13, color: "#4B5563" }}>
                Status changed to{" "}
                <span style={{ ...badge, ...(STATUS_COLORS[u.status] || STATUS_COLORS.Closed), fontSize: 11, padding: "2px 8px" }}>{u.status}</span>
              </div>
            )}
            {u.work_done && <ThreadField label="What was done" text={u.work_done} />}
            {u.delay_reason && <ThreadField label="Reason for delay" text={u.delay_reason} />}
            {u.remark && <div style={threadText}>{u.remark}</div>}
          </div>
        ))}
      </div>

      <div style={updateBox}>
        <div style={labelStyle}>Add an update</div>
        <div style={{ fontSize: 12, color: "#6B7280", marginBottom: 8 }}>
          {isAdmin
            ? "Change the status and/or add a remark. It's emailed to everyone on this ticket, in the same email thread."
            : "Add a remark or response. It's emailed to everyone on this ticket, in the same email thread."}
        </div>
        {isAdmin && (
          <select value={updateStatus} onChange={(e) => setUpdateStatus(e.target.value)} style={{ ...inputStyle, marginBottom: 8 }}>
            <option value="">Keep status ({ticket.status})</option>
            {/* Closing goes through "Close this ticket", which asks what was done. */}
            {ASSIGNEE_STATUSES.filter((s) => s !== ticket.status && s !== "Closed").map((s) => (
              <option key={s} value={s}>Change to: {s}</option>
            ))}
          </select>
        )}
        <textarea
          value={updateRemark}
          onChange={(e) => setUpdateRemark(e.target.value)}
          rows={3}
          placeholder="Write a remark..."
          style={{ ...inputStyle, fontSize: 14, lineHeight: 1.6, resize: "vertical" }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
          <button
            style={saveBtn}
            onClick={onSendUpdate}
            disabled={sendingUpdate || (!updateStatus && !updateRemark.trim())}
          >
            {sendingUpdate ? "Saving..." : "Add Update"}
          </button>
          {updateNotice && <span style={{ fontSize: 12, color: "#065F46" }}>{updateNotice}</span>}
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <div style={sectionHeading}>Activity</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
          {(ticket.activity || []).map((a, i) => (
            <div key={i} style={activityRow}>
              <b>{a.action === "followup" ? "🔔 " : ""}{a.author_name}</b>: {a.message}
              <span style={activityTime}>
                {fmtDateTime(a.created_at)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function TH({ children, className }) {
  return (
    <th className={className} style={{ padding: "11px 16px", fontSize: 11, fontWeight: 700, color: "#6B7280", textAlign: "left", letterSpacing: 0.6, textTransform: "uppercase", borderBottom: "1px solid #F3F4F6", whiteSpace: "nowrap" }}>
      {children}
    </th>
  );
}

const tableWrap = {
  background: "#fff",
  borderRadius: 12,
  boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
  overflow: "hidden",
};

const row = {
  borderBottom: "1px solid #F3F4F6",
};

const cell = {
  padding: "13px 16px",
  fontSize: 13,
  color: "#374151",
  cursor: "pointer",
};

const descCell = {
  maxWidth: 320,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const body = {
  padding: "20px clamp(16px, 4vw, 24px)",
  background: "#FAFBFC",
};

const ticketIdStyle = {
  fontSize: 13,
  fontWeight: 700,
  color: "#1976d2",
};

const badge = {
  padding: "4px 10px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
};

// ── Ticket window: readable text (Dec 2026) ─────────────────────────────
const titleStyle = { margin: "6px 0 12px", fontSize: 20, lineHeight: 1.3, color: "#111827", overflowWrap: "anywhere" };

const descriptionBox = {
  background: "#fff",
  border: "1px solid #E5E7EB",
  borderRadius: 8,
  padding: "14px 16px",
  marginBottom: 16,
  fontSize: 15,
  lineHeight: 1.65,
  color: "#1F2937",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
};

const detailLabel = { fontSize: 11, fontWeight: 600, color: "#6B7280", textTransform: "uppercase", letterSpacing: 0.5 };

function Detail({ label, value, sub }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={detailLabel}>{label}</div>
      <div style={{ fontSize: 14, color: "#111827", marginTop: 2, overflowWrap: "anywhere" }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: "#6B7280" }}>{sub}</div>}
    </div>
  );
}

const ccTag = { fontSize: 12, color: "#374151", background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: 999, padding: "2px 10px", overflowWrap: "anywhere" };

const sectionHeading = { fontSize: 14, fontWeight: 700, color: "#111827", marginTop: 4 };

const threadWho = { fontSize: 14, fontWeight: 600, color: "#111827" };
const threadMeta = { fontWeight: 400, color: "#6B7280" };
const threadText = { marginTop: 8, fontSize: 14, lineHeight: 1.7, color: "#1F2937", whiteSpace: "pre-wrap", overflowWrap: "anywhere" };

const ROLE_TAG = {
  Assignee: { background: "#DBEAFE", color: "#1E40AF" },
  Requester: { background: "#FEF3C7", color: "#92400E" },
  CC: { background: "#F3F4F6", color: "#374151" },
};
const roleTag = (role) => ({
  ...(ROLE_TAG[role] || ROLE_TAG.CC),
  marginLeft: 8, fontSize: 11, fontWeight: 600, padding: "1px 8px", borderRadius: 999, verticalAlign: "middle",
});

function ThreadField({ label, text }) {
  return (
    <div style={{ marginTop: 8 }}>
      <div style={detailLabel}>{label}</div>
      <div style={{ ...threadText, marginTop: 2 }}>{text}</div>
    </div>
  );
}

const updateBox = {
  background: "#F9FAFB",
  border: "1px solid #E5E7EB",
  borderRadius: 8,
  padding: 12,
  marginTop: 16,
};

const detailGrid = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))",
  gap: "14px 24px",
  lineHeight: 1.5,
  background: "#fff",
  border: "1px solid #E5E7EB",
  borderRadius: 8,
  padding: "14px 16px",
  marginBottom: 12,
};

// White card with a coloured left edge per role — easier to read long
// remarks on than a tinted box.
const threadEntry = (role) => ({
  background: "#fff",
  border: "1px solid #E5E7EB",
  borderLeft: `3px solid ${role === "Assignee" ? "#60A5FA" : role === "Requester" ? "#FBBF24" : "#D1D5DB"}`,
  borderRadius: 8,
  padding: "12px 16px",
});

const labelStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: "#374151",
  display: "block",
  marginBottom: 4,
};

const inputStyle = {
  padding: "8px 10px",
  border: "1px solid #D1D5DB",
  borderRadius: 6,
  fontSize: 13,
  outline: "none",
  fontFamily: "inherit",
  width: "100%",
  boxSizing: "border-box",
};


const closeBtn = {
  padding: "6px 14px",
  border: "none",
  borderRadius: 6,
  background: "#DC2626",
  color: "#fff",
  fontWeight: 600,
  fontSize: 12,
  cursor: "pointer",
};

const viewBtn = {
  padding: "6px 14px",
  border: "1px solid #D1D5DB",
  borderRadius: 6,
  background: "#fff",
  color: "#374151",
  fontWeight: 600,
  fontSize: 12,
  cursor: "pointer",
};

const saveBtn = {
  padding: "8px 16px",
  border: "none",
  borderRadius: 6,
  background: "#1976d2",
  color: "#fff",
  fontWeight: 600,
  cursor: "pointer",
  height: 34,
};

const cancelBtn = {
  padding: "8px 16px",
  border: "1px solid #E5E7EB",
  borderRadius: 6,
  background: "#fff",
  color: "#374151",
  fontWeight: 600,
  cursor: "pointer",
  height: 34,
};

const activityRow = {
  fontSize: 13,
  color: "#374151",
  background: "#F9FAFB",
  borderRadius: 6,
  padding: "8px 10px",
  display: "flex",
  justifyContent: "space-between",
  gap: 10,
  flexWrap: "wrap",
  overflowWrap: "anywhere",
};

const activityTime = {
  fontSize: 11,
  color: "#9CA3AF",
  whiteSpace: "nowrap",
};
