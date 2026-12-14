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

const C = {
  text: "#1E1D16",
  muted: "#6B6A5E",
  border: "#D9D8CC",
  soft: "#F5F4EE",
  olive: "#5F7A12",
  oliveText: "#4E6610",
  oliveSoft: "#EEF3D5",
  late: "#B5532A",
  lateSoft: "#FBE9DF",
};
const FONT = "Roboto, Arial, Helvetica, sans-serif";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const multiline = (s) => esc(s).replace(/\r?\n/g, "<br/>");

// IST parts of a moment. The 12-hour clock is built by hand: en-GB's hour12
// writes noon / midnight as "0:19 pm".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function istParts(d) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "numeric",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(d)).map((x) => [x.type, x.value])
  );
  const h24 = Number(p.hour) % 24;
  return {
    day: `${p.weekday} ${p.day} ${MONTHS[Number(p.month) - 1]}`, // "Fri 11 Dec"
    weekday: p.weekday,
    time: `${h24 % 12 || 12}:${p.minute} ${h24 < 12 ? "am" : "pm"}`, // "10:30 am"
  };
}
// "Fri 11 Dec, 10:30 am" (or "Fri 11 Dec" for older date-only deadlines).
const fmtWhen = (d, withTime = true) => {
  if (!d) return "";
  const p = istParts(d);
  return withTime ? `${p.day}, ${p.time}` : p.day;
};

// "13 minutes" / "12 hours" / "3 days" — rounded, for badges.
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function gap(ms) {
  const min = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (min < 60) return plural(min, "minute");
  const hours = Math.round(min / 60);
  if (hours < 48) return plural(hours, "hour");
  return plural(Math.round(hours / 24), "day");
}

const STATUS_TEXT = { Open: "Open", "In Progress": "In progress", Resolved: "Resolved", Closed: "Closed" };

// Deadline with a real time (older tickets have a date only).
const hasDueTime = (t) => !!(t.plan_date && t.plan_time);

function pill(text, late) {
  const [bg, fg] = late ? [C.late, "#FFFFFF"] : [C.soft, C.text];
  return `<span style="display:inline-block; background:${bg}; color:${fg}; padding:3px 10px; border-radius:4px; font-size:13px; font-weight:500; white-space:nowrap;">${esc(text)}</span>`;
}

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

const who = (name, designation) => esc(designation ? `${name}, ${designation}` : name || "");

// "label | value" rows; rows without a value are left out.
function rows(list, labelWidth = 110) {
  const body = list
    .filter(([, v]) => v)
    .map(([label, value]) => `
      <tr>
        <td width="${labelWidth}" style="width:${labelWidth}px; padding:5px 12px 5px 0; font-size:14px; color:${C.muted}; vertical-align:top;">${label}</td>
        <td style="padding:5px 0; font-size:14px; color:${C.text}; vertical-align:top;">${value}</td>
      </tr>`)
    .join("");
  return body ? `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${body}</table>` : "";
}

const section = (html, top = 18) => (html ? `<tr><td style="padding:${top}px 0 0;">${html}</td></tr>` : "");
const ruled = (html) => (html ? `<div style="border-top:1px solid ${C.border}; padding-top:14px;">${html}</div>` : "");

function button(url, outline) {
  if (!url) return "";
  const style = outline
    ? `border:1px solid ${C.olive}; color:${C.oliveText}; background:#FFFFFF; padding:10px 20px;`
    : `background:${C.olive}; color:#FFFFFF; padding:11px 20px;`;
  return `<a href="${esc(url)}" target="_blank" style="display:inline-block; ${style} text-decoration:none; font-size:15px; font-weight:500; border-radius:6px;">Open ticket in portal</a>`;
}

const textBlock = (label, value) =>
  value
    ? ruled(`<div style="font-size:13px; color:${C.muted}; margin-bottom:4px;">${label}</div><div style="font-size:15px; color:${C.text};">${multiline(value)}</div>`)
    : "";

function tile(label, when, late) {
  const p = istParts(when);
  const [bg, labelColor, sub] = late ? [C.lateSoft, C.text, C.text] : [C.soft, C.muted, C.muted];
  return `<td width="32%" style="background:${bg}; border-radius:6px; padding:10px 14px; vertical-align:top;">
      <div style="font-size:12px; color:${labelColor};">${esc(label)}</div>
      <div style="font-size:15px; font-weight:500; color:${C.text};">${p.day}</div>
      <div style="font-size:13px; color:${sub};">${p.time}</div>
    </td>`;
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

// The line above the card: "1 · New ticket · New · Critical · due …" on the
// left (this mail's number in the thread, what it is, its summary) and when
// it was sent on the right — as in the TKT-0126 mockup.
function topLine(top, preheader) {
  if (!top) return "";
  const when = fmtWhen(top.at || new Date());
  return `
      <tr><td align="center" style="padding:24px 12px 0;">
        <table width="600" cellpadding="0" cellspacing="0" style="width:100%; max-width:600px; border-collapse:collapse;">
          <tr>
            <td style="font-size:13px; color:${C.muted}; padding:0 0 10px;"><b style="color:${C.text};">${top.seq ? `${top.seq} · ` : ""}${esc(top.label)}</b> · ${esc(preheader)}</td>
            <td align="right" style="font-size:13px; color:${C.muted}; padding:0 0 10px 12px; white-space:nowrap; vertical-align:top;">${esc(when)}</td>
          </tr>
        </table>
      </td></tr>`;
}

function layout({ ticket, preheader, badge, content, portalUrl, outline, footer, top }) {
  // Invisible filler so the inbox preview shows only the preheader.
  const filler = "&#847;&zwnj;&nbsp;".repeat(60);
  // Roboto loads where the mail client allows web fonts (Apple Mail, iOS);
  // elsewhere the font stack falls back to Arial.
  return `<!doctype html>
  <html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap">
  </head>
  <body style="margin:0; padding:0; background:#FFFFFF; font-family:${FONT}; color:${C.text}; font-size:15px; line-height:1.55;">
    <div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:#FFFFFF;">${esc(preheader)}${filler}</div>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; background:#FFFFFF;">
      ${topLine(top, preheader)}
      <tr><td align="center" style="padding:${top ? "0" : "24px"} 12px 24px;">
        <table width="600" cellpadding="0" cellspacing="0" style="width:100%; max-width:600px; border:1px solid ${C.border}; border-radius:8px; border-collapse:separate;">
          <tr><td style="padding:26px 30px;">
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
              <tr><td>
                <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                  <tr>
                    <td style="font-size:13px; color:${C.muted};">${esc(ticket.ticket_id)}${ticket.priority ? ` · <b style="color:${C.text};">${esc(ticket.priority)}</b>` : ""}</td>
                    <td align="right">${pill(badge.text, badge.late)}</td>
                  </tr>
                </table>
              </td></tr>
              ${content}
              ${section(button(portalUrl, outline))}
              <tr><td style="padding:18px 0 0;">
                <div style="border-top:1px solid ${C.border}; padding-top:12px; font-size:12px; color:${C.muted};">${footer} Brisk Olive Admin Team</div>
              </td></tr>
            </table>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
  </html>`;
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
