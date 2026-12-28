import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import UpdateForm from "./updateform";
import { UserContext } from "../context/UserContext";
import TopBar from "../bo/TopBar";
import Icon from "../bo/icons";
import {
  Pill, DateCell, filterRows, includesText, sortRows, useListState, ListPanel, ListTable, RecordPanel, downloadCsv,
} from "../bo/ListKit";
import "../bo/bo.css";

// Renewals Records, on the Brisk Olive norm (like Renewal Items):
//   /updaterenewal              every recorded renewal event (list page)
//   /updaterenewal?event=ID     record page for one event
//   /updaterenewal?new=1        record a renewal (pick the item on the form)
// Archived items live in Renewal Items → Archive.

const API = process.env.REACT_APP_API_URL;

// ── Formats: 13 Nov 2026 · 07:00 · ₹2,63,663 · real minus ──────────────────
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return isNaN(x) ? "" : `${String(x.getDate()).padStart(2, "0")} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};
const fmtTime = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
};
const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : "");
const money = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const minus = (n) => (n < 0 ? `−${Math.abs(n)}` : String(n ?? 0));
const toDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const inMonth = (d, offset) => {
  if (!d) return false;
  const x = new Date(d), n = new Date();
  const m = new Date(n.getFullYear(), n.getMonth() + offset, 1);
  return x.getFullYear() === m.getFullYear() && x.getMonth() === m.getMonth();
};

// The DB stores "Renew" / "Discontinue"; older records used "Yes" / "No".
const isRenewed = (e) => e.renewal_required === "Yes" || e.renewal_required === "Renew";
const isDiscontinued = (e) => e.renewal_required === "No" || e.renewal_required === "Discontinue";

// Renewed on time, renewed late (days after the previous expiry), discontinued,
// or no decision. lateDays is the delay for a late renewal.
function outcome(e) {
  if (isRenewed(e)) {
    const on = e.new_renewal_date || e.createdAt;
    const prev = e.prev_expiry_date;
    const lateDays = on && prev ? Math.round((toDay(on) - toDay(prev)) / 86400000) : 0;
    return lateDays > 0
      ? { key: "late", word: "Done Late", tone: "warning", note: `${lateDays} day${lateDays === 1 ? "" : "s"} · ${minus(-lateDays)}`, lateDays }
      : { key: "done", word: "Done", tone: "success", note: "In time", lateDays: 0 };
  }
  if (isDiscontinued(e)) return { key: "discontinued", word: "Discontinued", tone: "danger", note: "", lateDays: 0 };
  return { key: "none", word: "No Decision", tone: "", note: "", lateDays: 0 };
}
const OUTCOME_ORDER = { late: 0, done: 1, discontinued: 2, none: 3 };
const eventDate = (e) => e.new_renewal_date || e.createdAt;
const eventKey = (e) => e.event_id || e._id;

const KPIS = [
  { key: "all", label: "Total", test: () => true },
  { key: "done", label: "Done In Time", tone: "success", test: (e) => e._out.key === "done" },
  { key: "late", label: "Done Late", tone: "warning", test: (e) => e._out.key === "late" },
  { key: "discontinued", label: "Discontinued", tone: "danger", test: (e) => e._out.key === "discontinued" },
];

const byValue = (list, prefix, get) =>
  [...new Set(list.map(get).filter(Boolean))].sort().map((v) => ({ key: `${prefix}:${v}`, label: v, test: (e) => get(e) === v }));

const filterGroupsFor = (list) => [
  {
    key: "status", label: "Status", options: [
      { key: "o:done", label: "Done In Time", test: (e) => e._out.key === "done" },
      { key: "o:late", label: "Done Late", test: (e) => e._out.key === "late" },
      { key: "o:discontinued", label: "Discontinued", test: (e) => e._out.key === "discontinued" },
      { key: "o:none", label: "No Decision", test: (e) => e._out.key === "none" },
    ],
  },
  { key: "category", label: "Category", options: byValue(list, "c", (e) => e.category) },
  {
    key: "when", label: "Renewed", options: [
      { key: "w:month", label: "Renewed This Month", test: (e) => inMonth(eventDate(e), 0) },
      { key: "w:last", label: "Renewed Last Month", test: (e) => inMonth(eventDate(e), -1) },
      { key: "w:year", label: "Renewed This Year", test: (e) => new Date(eventDate(e)).getFullYear() === new Date().getFullYear() },
    ],
  },
  { key: "mode", label: "Payment Mode", options: byValue(list, "m", (e) => e.payment_mode) },
];

const GROUP_BYS = [
  { key: "status", label: "Status", value: (e) => e._out.word },
  { key: "category", label: "Category", value: (e) => e.category || "Not Set" },
  { key: "item", label: "Item", value: (e) => e.item_name || "Not Set" },
  { key: "renewedBy", label: "Renewed By", value: (e) => e.renewed_by || "Not Set" },
  { key: "mode", label: "Payment Mode", value: (e) => e.payment_mode || "Not Set" },
  { key: "month", label: "Renewed Month", value: (e) => fmtDate(eventDate(e)).replace(/^\d+\s/, "") || "No Date" },
];

const SEARCH_FIELDS = [
  { field: "all", label: "Renewal" },
  { field: "item", label: "Item" },
  { field: "renewedBy", label: "Renewed By" },
  { field: "invoice", label: "Invoice / Ref" },
];
const searchMatch = (e, field, q) => {
  if (field === "item") return includesText(q, e.item_name, e.item_id);
  if (field === "renewedBy") return includesText(q, e.renewed_by);
  if (field === "invoice") return includesText(q, e.invoice_ref);
  return includesText(q, e.item_name, e.event_id, e.item_id, e.user_person, e.renewed_by, e.category, e.subcategory, e.invoice_ref);
};

const evNum = (e) => +((e.event_id || "").match(/(\d+)$/) || [])[1] || 0;
const COLUMNS = [
  { key: "event", label: "Event ID", sortValue: evNum, cell: (e) => <span className="bo-strong">{e.event_id}</span> },
  {
    key: "item", label: "Item", className: "bo-wrap", sortValue: (e) => (e.item_name || "").toLowerCase(),
    cell: (e) => <><span style={{ color: "var(--ink-body)" }}>{e.item_name}</span><span className="bo-sub">{e.item_id}</span></>,
  },
  {
    key: "category", label: "Category", sortValue: (e) => (e.category || "").toLowerCase(),
    cell: (e) => <>{e.category || <span className="bo-dash">—</span>}{e.subcategory && <span className="bo-sub">{e.subcategory}</span>}</>,
  },
  { key: "prev", label: "Previous Expiry", num: true, className: "bo-num", sortValue: (e) => e.prev_expiry_date || "", cell: (e) => <DateCell date={fmtDate(e.prev_expiry_date)} /> },
  { key: "renewed", label: "Renewed On", num: true, className: "bo-num", sortValue: (e) => e.new_renewal_date || "", cell: (e) => <DateCell date={fmtDate(e.new_renewal_date)} /> },
  { key: "expiry", label: "New Expiry", num: true, className: "bo-num", sortValue: (e) => e.new_expiry_date || "", cell: (e) => <DateCell date={fmtDate(e.new_expiry_date)} /> },
  {
    key: "amount", label: "Amount", num: true, className: "bo-num", sortValue: (e) => +e.renewal_amount || 0,
    cell: (e) => (e.renewal_amount ? money(e.renewal_amount) : <span className="bo-dash">—</span>),
  },
  { key: "by", label: "Renewed By", sortValue: (e) => (e.renewed_by || "").toLowerCase(), cell: (e) => e.renewed_by || <span className="bo-dash">—</span> },
  {
    key: "status", label: "Status", sortValue: (e) => OUTCOME_ORDER[e._out.key],
    cell: (e) => <><Pill tone={e._out.tone}>{e._out.word}</Pill>{e._out.note && <span className="bo-note">{e._out.note}</span>}</>,
  },
  {
    key: "recorded", label: "Recorded On", num: true, className: "bo-num", sortValue: (e) => +new Date(e.createdAt || 0),
    cell: (e) => <DateCell date={fmtDate(e.createdAt)} time={fmtTime(e.createdAt)} />,
  },
];
const byNewest = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);

export default function RenewalEventsPage() {
  const { user } = useContext(UserContext);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const eventId = params.get("event");
  const isNew = params.get("new") === "1";

  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const list = useListState();
  const { view, sort, selected } = list;

  const fetchEvents = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/renewal-events`);
      const data = await res.json();
      if (data.success) { setEvents(data.data); setLoadError(""); }
      else setLoadError(data.message || "Could not load renewal records");
    } catch {
      setLoadError("Could not load renewal records. Check your connection.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { fetchEvents(); }, [fetchEvents]);

  const all = useMemo(() => events.map((e) => ({ ...e, _out: outcome(e) })), [events]);
  const filterGroups = useMemo(() => filterGroupsFor(all), [all]);
  const rows = useMemo(
    () => sortRows(filterRows(all, view, { kpis: KPIS, filterGroups, searchMatch }), sort, COLUMNS, byNewest),
    [all, view, sort, filterGroups]
  );
  const counts = useMemo(() => Object.fromEntries(KPIS.map((k) => [k.key, all.filter(k.test).length])), [all]);

  const frame = (children) => (
    <div className="bo bo-page">
      <TopBar menus={[{ label: "Renewals Records", to: "/updaterenewal", active: true }]} />
      {children}
    </div>
  );

  if (isNew) {
    return frame(
      <>
        <RecordPanel listName="Renewals Records" onBack={() => setParams({})} recordName="Record Renewal" />
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <h2 className="bo-rec-name" style={{ marginBottom: 20 }}>Record Renewal</h2>
            <UpdateForm
              embedded
              onSave={(saved) => { fetchEvents().then(() => setParams(saved?.event_id ? { event: saved.event_id } : {})); }}
              onCancel={() => setParams({})}
            />
          </article>
        </div>
      </>
    );
  }

  if (eventId) {
    const ev = all.find((e) => eventKey(e) === eventId) || null;
    const index = rows.findIndex((e) => eventKey(e) === eventId);
    return frame(
      <EventRecord
        ev={ev}
        loading={loading}
        position={index >= 0 ? { index, total: rows.length } : null}
        onPrev={() => index > 0 && setParams({ event: eventKey(rows[index - 1]) })}
        onNext={() => index >= 0 && index < rows.length - 1 && setParams({ event: eventKey(rows[index + 1]) })}
        onBack={() => setParams({})}
        onOpenItem={(id) => navigate(`/?item=${encodeURIComponent(id)}`)}
      />
    );
  }

  const grouping = GROUP_BYS.find((g) => g.key === view.groupBy);
  const exportSelected = () => {
    const chosen = rows.filter((e) => selected.has(e._id));
    downloadCsv(
      `renewals-records-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Event ID", "Item ID", "Item", "Category", "Subcategory", "Decision", "Status", "Previous Expiry", "Renewed On", "New Expiry",
        "Amount", "Payment Mode", "Card Holder", "Invoice / Ref", "Renewed By", "Recorded On"],
      chosen.map((e) => [e.event_id, e.item_id, e.item_name, e.category, e.subcategory, e.renewal_required,
        [e._out.word, e._out.note].filter(Boolean).join(" · "), fmtDate(e.prev_expiry_date), fmtDate(e.new_renewal_date),
        fmtDate(e.new_expiry_date), e.renewal_amount ?? "", e.payment_mode, e.card_holder, e.invoice_ref, e.renewed_by, fmtDateTime(e.createdAt)])
    );
  };

  return frame(
    <>
      <ListPanel
        title="Renewals Records"
        kpis={KPIS}
        counts={counts}
        list={list}
        filterGroups={filterGroups}
        groupBys={GROUP_BYS}
        searchFields={SEARCH_FIELDS}
        searchPlaceholder="Search item, event ID, renewed by, invoice…"
        favoritesKey={`bo.favorites.renewalRecords.${user?.email || ""}`}
        primary={
          <button className="bo-primary" type="button" onClick={() => setParams({ new: "1" })}>
            <Icon name="plus" size={14} strokeWidth={3} />Record Renewal
          </button>
        }
        actions={[{ label: "Export", onClick: exportSelected }]}
        total={rows.length}
        grouping={grouping}
      />
      <ListTable
        list={list}
        rows={rows}
        columns={COLUMNS}
        grouping={grouping}
        onOpen={(e) => setParams({ event: eventKey(e) })}
        rowLabel={(e) => e.event_id}
        loading={loading}
        loadingText="Loading renewal records…"
        error={loadError}
        emptyText={all.length ? "No renewals match this search." : "No renewals recorded yet."}
      />
    </>
  );
}

// ── Record page ───────────────────────────────────────────────────────────
function EventRecord({ ev, loading, position, onPrev, onNext, onBack, onOpenItem }) {
  const panel = (actions) => (
    <RecordPanel position={position} onPrev={onPrev} onNext={onNext} listName="Renewals Records" onBack={onBack} recordName={ev ? ev.event_id : "Renewal"}>
      {actions}
    </RecordPanel>
  );
  if (!ev) {
    return (
      <>
        {panel()}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>{loading ? "Loading renewal…" : "This renewal record doesn't exist."}</p>
          </article>
        </div>
      </>
    );
  }

  const o = ev._out;
  const empty = <span className="bo-empty">Not provided</span>;
  const val = (v) => (v === "" || v == null ? empty : v);
  const date = (d) => (d ? fmtDate(d) : empty);
  const decision = isRenewed(ev) ? "Renewed" : isDiscontinued(ev) ? "Discontinued" : "No Decision";

  return (
    <>
      {panel(
        <>
          <div><button className="bo-primary" type="button" onClick={() => onOpenItem(ev.item_id)}>Open Item</button></div>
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
              {["Recorded", decision].map((s, i) => <span key={s} className="bo-stage" aria-current={i === 1 ? "step" : undefined}>{s}</span>)}
            </div>
            <span><Pill tone={o.tone}>{o.word}</Pill>{o.note && <span className="bo-note">{o.note}</span>}</span>
          </div>

          <div className="bo-rec-head">
            <div style={{ minWidth: 0, flex: "1 1 360px" }}>
              <h2 className="bo-rec-name">{ev.item_name}</h2>
              <div className="bo-rec-sub">{[ev.event_id, ev.item_id, ev.category, ev.subcategory].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="bo-stats">
              <div className="bo-stat"><span><b>{fmtDate(ev.new_renewal_date) || "—"}</b>Renewed On</span></div>
              <div className="bo-stat"><span><b>{fmtDate(ev.new_expiry_date) || "—"}</b>New Expiry</span></div>
              <div className="bo-stat"><span><b>{ev.renewal_amount ? money(ev.renewal_amount) : "—"}</b>Amount</span></div>
              <div className="bo-stat"><span><b className={o.lateDays > 0 ? "bo-neg" : undefined}>{isRenewed(ev) ? minus(-o.lateDays) : "—"}</b>Score</span></div>
            </div>
          </div>

          {ev.close_reason && (
            <div className="bo-callout danger"><b>Reason for Closing</b><div>{ev.close_reason}</div></div>
          )}

          <div className="bo-cols">
            <section>
              <h3 className="bo-sec">Dates</h3>
              <dl className="bo-fields">
                <dt>Decision</dt><dd>{decision}</dd>
                <dt>Previous Start</dt><dd>{date(ev.prev_start_date)}</dd>
                <dt>Previous Expiry</dt><dd>{date(ev.prev_expiry_date)}</dd>
                <dt>Renewed On</dt><dd>{date(ev.new_renewal_date)}</dd>
                <dt>Frequency</dt><dd>{val(ev.frequency)}</dd>
                <dt>New Expiry</dt><dd>{date(ev.new_expiry_date)}</dd>
                <dt>Next Due</dt><dd>{date(ev.next_due_date)}</dd>
              </dl>
            </section>
            <section>
              <h3 className="bo-sec">Payment</h3>
              <dl className="bo-fields">
                <dt>Amount</dt><dd>{ev.renewal_amount ? money(ev.renewal_amount) : empty}</dd>
                <dt>Payment Mode</dt><dd>{val(ev.payment_mode)}</dd>
                <dt>Card Holder</dt><dd>{val(ev.card_holder)}</dd>
                <dt>Invoice / Ref</dt><dd>{val(ev.invoice_ref)}</dd>
                <dt>Renewed By</dt><dd>{val(ev.renewed_by)}</dd>
                <dt>Proof</dt><dd>{ev.proof_link ? <a href={ev.proof_link} target="_blank" rel="noreferrer">{ev.proof_link}</a> : empty}</dd>
              </dl>
            </section>
          </div>
          <div className="bo-cols">
            <section>
              <h3 className="bo-sec">Other</h3>
              <dl className="bo-fields">
                <dt>Remarks</dt><dd style={{ whiteSpace: "pre-wrap" }}>{val(ev.remarks)}</dd>
                <dt>Email Sent</dt><dd>{val(ev.email_sent)}</dd>
                {ev.category === "Warranty" && (
                  <>
                    <dt>User</dt><dd>{val(ev.user_person)}</dd>
                    <dt>User Department</dt><dd>{val(ev.user_department)}</dd>
                  </>
                )}
                <dt>Recorded On</dt><dd>{ev.createdAt ? fmtDateTime(ev.createdAt) : empty}</dd>
              </dl>
            </section>
          </div>
        </article>
      </div>
    </>
  );
}
