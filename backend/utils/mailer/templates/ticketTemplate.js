// Ticket emails — one per event, all in the ticket's single email thread
// (Dec 2026 redesign, Brisk Olive brand, from the "TKT-0126 email trail"
// mockup):
//   new     — the request: who needs what, by when, details, attachment
//   update  — one remark / status change, big, with the ticket + due time
//   closed  — raised / due / closed tiles, What was done, Reason for delay
// The thread itself is the history, so each email carries only its event.
// The badge states the real gap to the Action Needed By time ("overdue by 13
// minutes", "Closed 12 hours after due time"); the score stays on the
// working-day rule (utils/ticketScore.js).
//
// Email-safe HTML: tables + inline styles only (Gmail / Outlook strip <style>).
const { ticketScore } = require("../../ticketScore");

const {
  C, esc, multiline, istParts, fmtWhen, plural, gap, pill, who, rows, section, ruled,
  button, textBlock, tile, tiles, headline, keyDate, layout: oliveLayout,
} = require("./oliveMail");

const STATUS_TEXT = { Open: "Open", "In Progress": "In progress", Resolved: "Resolved", Closed: "Closed" };

// Deadline with a real time (older tickets have a date only).
const hasDueTime = (t) => !!(t.plan_date && t.plan_time);

// Badge for an open ticket: "In progress · due in 3 hours" / "… overdue by 13 minutes".
function openBadge(ticket, now) {
  const status = STATUS_TEXT[ticket.status] || ticket.status || "Open";
  if (!hasDueTime(ticket)) {
    const { label } = ticketScore(ticket, now);
    return { text: label === "Overdue" ? `${status} · overdue` : status, late: label === "Overdue" };
  }
  const ms = new Date(ticket.plan_date) - now;
  return ms >= 0
    ? { text: `${status} · due in ${gap(ms)}`, late: false }
    : { text: `${status} · overdue by ${gap(ms)}`, late: true };
}

// Badge for a closed ticket: "Closed 12 hours after due time" / "Closed on time".
function closedBadge(ticket) {
  const doneAt = ticket.done_date ? new Date(ticket.done_date) : new Date();
  if (hasDueTime(ticket)) {
    const ms = doneAt - new Date(ticket.plan_date);
    return ms > 0
      ? { text: `Closed ${gap(ms)} after due time`, late: true }
      : { text: "Closed on time", late: false };
  }
  const { label, score } = ticketScore(ticket);
  if (label === "Closed Late") return { text: `Closed ${plural(-score, "working day")} late`, late: true };
  return { text: label === "Closed (In Time)" ? "Closed on time" : "Closed", late: false };
}

// First few words of a remark, for the history line: "Vehicle UP14MT5548 is assigned…".
function gist(text, words = 5) {
  const firstSentence = String(text || "").trim().split(/(?<=[.!?])\s+|\r?\n/)[0];
  const w = firstSentence.split(/\s+/).filter(Boolean);
  if (!w.length) return "update";
  const short = w.slice(0, words).join(" ").replace(/[.,;:]+$/, "");
  return w.length > words ? `${short}…` : short;
}

// "Fri 7:26 am in progress · Fri 10:43 am Vehicle UP14MT5548 is assigned… · Fri 10:19 pm closed"
function historyLine(ticket) {
  const items = (ticket.updates || []).filter((u) => u.created_at && !Number.isNaN(new Date(u.created_at).getTime())).map((u) => {
    const p = istParts(u.created_at);
    const what = u.status ? (STATUS_TEXT[u.status] || u.status).toLowerCase() : gist(u.remark);
    return `${p.weekday} ${p.time} ${what}`;
  });
  return items.length ? `History: ${esc(items.slice(-8).join(" · "))} · ` : "";
}

// The card, with the ticket id + priority top left and the portal button.
function layout({ ticket, portalUrl, outline, ...rest }) {
  return oliveLayout({
    ...rest,
    head: `${esc(ticket.ticket_id)}${ticket.priority ? ` · <b style="color:${C.text};">${esc(ticket.priority)}</b>` : ""}`,
    cta: button(portalUrl, outline),
  });
}

const REPLY_NOTE = "Replies to this email aren't recorded. Add remarks in the portal. ·";

function newTicket(ticket, { attachmentUrl, portalUrl, now, top }) {
  const due = fmtWhen(ticket.plan_date, !!ticket.plan_time);
  const badge = { text: "New ticket", late: false };
  const relative = hasDueTime(ticket)
    ? (new Date(ticket.plan_date) >= now ? `${gap(ticket.plan_date - now)} from now` : `overdue by ${gap(ticket.plan_date - now)}`)
    : "";
  const attachment = ticket.attachment_link || attachmentUrl;
  // Uploaded file: its own name without the extension ("Outward request form").
  const attachmentText = !ticket.attachment_link && ticket.attachment_file_name
    ? ticket.attachment_file_name.replace(/\.[^.]{1,5}$/, "")
    : "View attachment";

  const content = [
    section(`
      <div style="font-size:22px; font-weight:700; line-height:1.3; color:${C.text};">${esc(ticket.title)}</div>
      <div style="margin-top:6px; font-size:14px; color:${C.muted};">Raised by ${who(ticket.raised_by_name, ticket.raised_by_designation)}</div>`),
    due
      ? section(`
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate; background:${C.soft}; border-radius:6px;">
        <tr>
          <td style="padding:14px 18px;">
            <div style="font-size:13px; color:${C.muted};">Action needed by</div>
            <div style="font-size:20px; font-weight:700; color:${C.text};">${esc(due)}</div>
          </td>
          <td align="right" style="padding:14px 18px; font-size:14px; color:${C.muted};">${esc(relative)}</td>
        </tr>
      </table>`)
      : "",
    section(rows([
      ["Assigned to", ticket.assigned_to_name ? who(ticket.assigned_to_name, ticket.assigned_to_designation) : ""],
      ["Details", multiline(ticket.description)],
      ["Short notice reason", ticket.short_notice_reason ? multiline(ticket.short_notice_reason) : ""],
      ["Attachment", attachment ? `<a href="${esc(attachment)}" target="_blank" style="color:${C.oliveText};">${esc(attachmentText)}</a>` : ""],
    ])),
  ].join("");

  return layout({
    ticket,
    top,
    preheader: ["New", ticket.priority, due && `due ${due}`].filter(Boolean).join(" · "),
    badge,
    content,
    portalUrl,
    footer: REPLY_NOTE,
  });
}

function updateEmail(ticket, { update, actor, addedCc, portalUrl, now, top }) {
  const badge = openBadge(ticket, now);
  const name = actor?.name || update?.author_name || "Someone";
  const status = update?.status ? STATUS_TEXT[update.status] || update.status : "";
  const remark = update?.remark || "";

  // As in the mockup: the badge carries the new status, so a remark (with or
  // without a status change) reads "… added an update".
  const kicker = remark || !status ? `${name} added an update` : `${name} changed the status`;
  const big = remark || (status ? `Status changed to ${status}.` : addedCc?.length ? `Added to CC: ${addedCc.join(", ")}` : "");
  const overdue = badge.late;

  const content = [
    section(`
      <div style="font-size:14px; color:${C.muted}; margin-bottom:6px;">${esc(kicker)}</div>
      <div style="font-size:15px; font-weight:400; line-height:1.55; color:${C.text};">${multiline(big)}</div>`),
    section(ruled(rows([
      ["Ticket", esc(ticket.raised_by_name ? `${ticket.title} for ${ticket.raised_by_name}` : ticket.title)],
      [overdue ? "Was due" : "Due", esc(fmtWhen(ticket.plan_date, !!ticket.plan_time))],
      ["CC added", status || remark ? esc((addedCc || []).join(", ")) : ""],
    ]))),
  ].join("");

  return layout({ ticket, preheader: badge.text, badge, content, portalUrl, footer: REPLY_NOTE, top });
}

function closedEmail(ticket, { update, actor, portalUrl, top }) {
  const badge = closedBadge(ticket);
  const { score } = ticketScore(ticket);
  const closedAt = ticket.done_date || update?.created_at || new Date();
  const closer = actor?.name ? who(actor.name, actor.designation) : who(update?.author_name, update?.author_designation);

  const tiles = [
    tile("Raised", ticket.createdAt, false),
    ticket.plan_date ? tile("Due", ticket.plan_date, false) : "",
    tile(score === null ? "Closed" : `Closed · score ${score}`, closedAt, badge.late),
  ].filter(Boolean);

  const content = [
    section(`
      <div style="font-size:22px; font-weight:700; line-height:1.3; color:${C.text};">${esc(ticket.title)}</div>
      <div style="margin-top:6px; font-size:14px; color:${C.muted};">Closed by ${closer}</div>`),
    section(`
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
        <tr>${tiles.join(`<td width="8" style="width:8px; font-size:0;">&nbsp;</td>`)}</tr>
      </table>`),
    section(textBlock("What was done", update?.work_done)),
    section(textBlock("Reason for delay", update?.delay_reason)),
    section(textBlock("Remark", update?.remark)),
  ].join("");

  return layout({
    ticket,
    top,
    preheader: score === null ? badge.text : `${badge.text} · score ${score}`,
    badge,
    content,
    portalUrl,
    outline: true,
    footer: historyLine(ticket),
  });
}

// kind: "new" | "update" | "closed". update: the thread entry this email is
// about. actor: { name, designation } of whoever acted. addedCc: addresses
// added to CC in this event.
// seq: this mail's number in the ticket's thread (see sendTicketMail.js).
module.exports = (ticket, { kind = "update", update = null, actor = null, addedCc = [], attachmentUrl = "", portalUrl = "", seq = 0, now = new Date() } = {}) => {
  const top = { seq, label: { new: "New ticket", closed: "Closed" }[kind] || "Update", at: now };
  if (kind === "new") return newTicket(ticket, { attachmentUrl, portalUrl, now, top });
  if (kind === "closed") return closedEmail(ticket, { update, actor, portalUrl, top });
  return updateEmail(ticket, { update, actor, addedCc, portalUrl, now, top });
};
