// Travel request emails — same Brisk Olive card as the ticket emails
// (templates/oliveMail.js), one per event, all in the request's single
// email thread, each with its number on the top line:
//   submitted        → manager: needs approval
//   noManager        → admin: no manager mailbox found, please forward
//   approved         → admin: book by the due time
//   rejected         → employee
//   booked/cancelled → employee (manager + admin CC'd)
//   managerReminder / managerEscalation / adminReminder / adminEscalation
const {
  C, esc, multiline, istParts, fmtWhen, gap, who, rows, section, ruled,
  button, textBlock, tile, tiles, headline, keyDate, layout,
} = require("./oliveMail");
const { describeLag } = require("../../travel/travelRules");

// Escalations go to the Management mailbox, read by Sunil Prem.
const MANAGEMENT_GREETING = "Dear Sunil Prem Sir,";
const FOOTER = "Automated mail from Travel Management. ·";

const money = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");

// Form dates are plain "YYYY-MM-DD" calendar days, not instants.
const day = (ymd) => {
  if (!ymd) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? new Date(`${ymd}T12:00:00+05:30`) : new Date(ymd);
  return Number.isNaN(d.getTime()) ? "" : istParts(d).day;
};
// "Morning (6 AM – 12 PM)" → "Morning".
const slot = (s) => String(s || "").replace(/\s*\(.*\)\s*$/, "");
const leg = (date, time, mode) => [day(date), slot(time), mode].filter(Boolean).join(" · ");

const route = (t) => `${t.from} → ${t.to}`;

function travellers(t) {
  const others = (t.coTravellers || []).filter(Boolean);
  return esc([t.employee, ...others].join(", "));
}

// "Other" shows what was typed: "Other (Auto rickshaw)".
const modeText = (mode, other) => (mode === "Other" && other ? `Other (${other})` : mode);

// "Due by Mon 14 Dec (1 month before departure) — 4 days late, score -4".
// Hour rules (Company Car / Hired Car) show the time too. Requests from before
// noticeRule existed were all 1 month.
function noticeText(t) {
  if (!t.noticeDeadline) return "";
  const when = /^\d{4}-\d{2}-\d{2}$/.test(t.noticeDeadline) ? day(t.noticeDeadline) : fmtWhen(t.noticeDeadline);
  const due = `Due by ${esc(when)} (${esc(t.noticeRule || "1 month before departure")})`;
  if (!(t.noticeLateDays > 0)) return `${due} — on time`;
  const n = t.noticeLateDays;
  return `${due} — <span style="color:${C.late}; font-weight:500;">${n} day${n === 1 ? "" : "s"} late, score ${t.employeeScore}</span>`;
}

// The trip itself — the same rows in every mail.
function tripRows(t) {
  return rows([
    ["Travellers", travellers(t)],
    ["Department", esc([t.dept, t.category].filter(Boolean).join(" · "))],
    ["Purpose", multiline(t.purpose)],
    ["Onward", esc(leg(t.outDate, t.outTime, modeText(t.outMode, t.outModeOther)))],
    ["Return", t.returnRequired === "Yes" ? esc(leg(t.returnDate, t.returnTime, modeText(t.returnMode, t.returnModeOther))) : "Not required"],
    ["Hotel", t.hotel === "Yes" ? esc([t.hotelAddress, [day(t.checkin), day(t.checkout)].filter(Boolean).join(" – ")].filter(Boolean).join(" · ")) : "Not required"],
    ["Booking", esc([t.journeyType, t.unplannedApproved && `approved by ${t.unplannedApproved}`, t.bookingType].filter(Boolean).join(" · "))],
    ["Estimate", esc(money(t.estimate) + (t.pettyCash === "Yes" ? ` · petty cash ${money(t.pettyCashAmount)}` : ""))],
    ["Event", t.eventName ? esc(`${t.eventName}${t.eventDate ? ` (${day(t.eventDate)})` : ""}`) : ""],
    ["Raised", t.eventName ? `${esc(describeLag(t.eventLagDays))} after the event was created` : ""],
    ["Notice", noticeText(t)],
    ["Manager", esc(t.manager)],
  ], 100);
}

const departure = (t, now) => {
  const at = t.departureAt ? new Date(t.departureAt) : null;
  const note = at ? (at >= now ? `in ${gap(at - now)}` : `${gap(now - at)} ago`) : "";
  return keyDate("Departure", leg(t.outDate, t.outTime) || "-", note);
};

// "Dear …," + a line, above the main content.
const lead = (greeting, text) => `
      ${greeting ? `<div style="font-size:15px; color:${C.text}; margin-bottom:8px;">${esc(greeting)}</div>` : ""}
      <div style="font-size:15px; color:${C.text};">${text}</div>`;

const raisedBy = (t) => `Raised by ${who(t.employee, t.designation)}${t.empid ? ` (${esc(t.empid)})` : ""}`;

function card(t, { kind, label, badge, preheader, content, cta, seq, now }) {
  return layout({
    head: `${esc(t.travel_id)}${t.bookingType ? ` · <b style="color:${C.text};">${esc(t.bookingType)}</b>` : ""}`,
    top: { seq, label, at: now },
    preheader,
    badge,
    content: content.join(""),
    cta,
    footer: FOOTER,
    kind,
  });
}

const KINDS = {
  submitted: (t, o) => ({
    label: "New request",
    badge: { text: "Awaiting manager approval", late: false },
    preheader: `${t.employee} · ${route(t)} · ${day(t.outDate)}`,
    content: [
      section(lead(`Dear ${t.manager},`, `<b>${esc(t.employee)}</b> has raised a travel request that needs your approval.`)),
      section(headline(route(t), raisedBy(t))),
      section(departure(t, o.now)),
      section(tripRows(t)),
    ],
    cta: button(o.links.approvals, false, "Review & approve"),
  }),

  noManager: (t, o) => ({
    label: "New request",
    badge: { text: "No manager email", late: true },
    preheader: `Forward to ${t.manager} for approval`,
    content: [
      section(lead("", `No email address was found for the approving manager <b>${esc(t.manager)}</b>. Please forward this request to them for approval.`)),
      section(headline(route(t), raisedBy(t))),
      section(departure(t, o.now)),
      section(tripRows(t)),
    ],
    cta: button(o.links.admin, false, "Open travel portal"),
  }),

  approved: (t, o) => ({
    label: "Approved",
    badge: { text: `Approved · book by ${fmtWhen(t.adminDueAt)}`, late: false },
    preheader: `Approved by ${t.managerActionBy || t.manager} · book by ${fmtWhen(t.adminDueAt)}`,
    content: [
      section(lead("", `<b>${esc(t.managerActionBy || t.manager)}</b> approved this request. Please arrange the tickets by <b>${esc(fmtWhen(t.adminDueAt))}</b> (2-day booking window).`)),
      section(textBlock("Manager remarks", t.managerRemarks)),
      section(headline(route(t), raisedBy(t))),
      section(departure(t, o.now)),
      section(tripRows(t)),
    ],
    cta: button(o.links.admin, false, "Open admin queue"),
  }),

  rejected: (t, o) => ({
    label: "Rejected",
    badge: { text: "Rejected by manager", late: true },
    preheader: `Rejected by ${t.managerActionBy || t.manager}`,
    content: [
      section(lead(`Dear ${t.employee},`, `Your travel request was <b>rejected by ${esc(t.managerActionBy || t.manager)}</b>.`)),
      section(textBlock("Reason", t.managerRemarks || "-")),
      section(headline(route(t), raisedBy(t))),
      section(departure(t, o.now)),
      section(tripRows(t)),
    ],
    cta: button(o.links.mine, true, "View my requests"),
  }),

  outcome: (t, o) => {
    const booked = t.status === "Booked";
    const late = t.adminDelayDays > 0;
    const by = t.adminActionBy || "Admin";
    const delayText = late
      ? `Booked ${t.adminDelayDays} day(s) after the 2-day window — ${t.shortNotice ? "submitted at short notice, so Admin is not scored" : `Admin score ${t.adminScore}`}.`
      : "";
    const files = (t.bookingAttachments || []).length;
    return {
      label: booked ? "Booked" : "Cancelled",
      badge: booked
        ? { text: late ? `Booked ${t.adminDelayDays} day(s) late` : "Booked on time", late }
        : { text: "Cancelled by admin", late: true },
      preheader: booked ? `Booked by ${by}${t.bookingCost != null ? ` · ${money(t.bookingCost)}` : ""}` : `Cancelled by ${by}`,
      content: [
        section(lead(`Dear ${t.employee},`, booked
          ? `Your travel has been <b>booked</b> by ${esc(by)}.${files ? ` The ticket${files === 1 ? " is" : "s are"} attached to this email.` : ""}`
          : `Your travel request was <b>cancelled</b> by ${esc(by)}.`)),
        section(headline(route(t), raisedBy(t))),
        section(tiles([
          tile("Raised", t.createdAt, false),
          t.managerActionAt ? tile("Approved", t.managerActionAt, false) : "",
          t.adminActionAt ? tile(booked ? "Booked" : "Cancelled", t.adminActionAt, late) : "",
        ])),
        section(textBlock("Booking details", t.bookingDetails)),
        section(ruled(rows([
          ["Cost", t.bookingCost != null ? esc(`${money(t.bookingCost)} (estimate ${money(t.estimate)})`) : ""],
          ["Delay", late ? `<span style="color:${C.late}; font-weight:500;">${esc(delayText)}</span>` : ""],
        ]))),
        section(textBlock(booked ? "Admin remarks" : "Reason", t.adminRemarks)),
        section(departure(t, o.now)),
        section(tripRows(t)),
      ],
      cta: button(o.links.mine, true, "View my requests"),
    };
  },

  managerReminder: (t, o) => ({
    label: "Reminder",
    badge: { text: `Awaiting approval · ${gap(o.now - new Date(t.createdAt))}`, late: false },
    preheader: `Waiting for ${t.manager}'s approval since ${fmtWhen(t.createdAt)}`,
    content: [
      section(lead(`Dear ${t.manager},`, `Reminder: this travel request has been waiting for your approval since <b>${esc(fmtWhen(t.createdAt))}</b>.`)),
      section(headline(route(t), raisedBy(t))),
      section(departure(t, o.now)),
      section(tripRows(t)),
    ],
    cta: button(o.links.approvals, false, "Review & approve"),
  }),

  managerEscalation: (t, o) => ({
    label: "Escalation",
    badge: { text: "Manager approval overdue", late: true },
    preheader: `${t.manager} hasn't acted for over 48 hours`,
    content: [
      section(lead(MANAGEMENT_GREETING, `<b>Escalation:</b> this travel request has not been approved or rejected by <b>${esc(t.manager)}</b> for over 48 hours (raised ${esc(fmtWhen(t.createdAt))}).`)),
      section(headline(route(t), raisedBy(t))),
      section(departure(t, o.now)),
      section(tripRows(t)),
    ],
    cta: button(o.links.approvals, false, "Open approvals"),
  }),

  adminReminder: (t, o) => {
    const due = t.adminDueAt ? new Date(t.adminDueAt) : null;
    return {
      label: "Reminder",
      badge: { text: due ? `Booking due in ${gap(due - o.now)}` : "Booking pending", late: false },
      preheader: `Booking due by ${fmtWhen(t.adminDueAt)}`,
      content: [
        section(lead("", `Reminder: this approved travel request still needs tickets. Booking is due by <b>${esc(fmtWhen(t.adminDueAt))}</b>.`)),
        section(headline(route(t), raisedBy(t))),
        section(departure(t, o.now)),
        section(tripRows(t)),
      ],
      cta: button(o.links.admin, false, "Open admin queue"),
    };
  },

  adminEscalation: (t, o) => {
    const due = t.adminDueAt ? new Date(t.adminDueAt) : o.now;
    return {
      label: "Escalation",
      badge: { text: `Booking overdue by ${gap(o.now - due)}`, late: true },
      preheader: `Not booked within the 2-day window (due ${fmtWhen(t.adminDueAt)})`,
      content: [
        section(lead(MANAGEMENT_GREETING, `<b>Escalation:</b> Admin has not booked this approved travel request within the 2-day window (due ${esc(fmtWhen(t.adminDueAt))}). ${
          t.shortNotice
            ? "It was submitted less than a month before departure, so Admin is not scored on it."
            : "Admin scoring of -1 per day late applies until it is booked."
        }`)),
        section(headline(route(t), raisedBy(t))),
        section(departure(t, o.now)),
        section(tripRows(t)),
      ],
      cta: button(o.links.admin, false, "Open admin queue"),
    };
  },
};

// links: { approvals, admin, mine } portal URLs. seq: this mail's number in
// the request's thread (see services/travelMails.js).
module.exports = (t, { kind, links = {}, seq = 0, now = new Date() } = {}) => {
  const build = KINDS[kind];
  if (!build) throw new Error(`Unknown travel mail kind: ${kind}`);
  const parts = build(t, { links, now });
  return card(t, { ...parts, kind, seq, now });
};
module.exports.KINDS = Object.keys(KINDS);
