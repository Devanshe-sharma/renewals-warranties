// The ticket email, used for every mail on a ticket (raised, status changed,
// remark added) so the whole thread shows the same up-to-date card each time.
//
// Layout (Dec 2026 redesign, for readability): a coloured status bar, what
// just happened, the request itself (title + description), a short list of
// details, then the updates — only once there are any. Empty fields are left
// out instead of printing "—" / "No remarks yet": a new ticket is a request,
// so it shows no response section at all.
//
// Email-safe HTML: tables + inline styles only (Gmail / Outlook strip <style>).
const { ticketScore, formatTurnaround } = require("../../ticketScore");

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const multiline = (s) => esc(s).replace(/\r?\n/g, "<br/>");

// "04 Dec 2026, 11:30 AM", always in IST (the server runs in UTC). The month
// is built by hand — some ICU versions abbreviate September as "Sept" — and
// so is the 12-hour clock: en-GB's hour12 writes noon / midnight as "0:19 PM".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDateTime(d, withTime = true) {
  if (!d) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata", day: "2-digit", month: "numeric", year: "numeric",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(d)).map((x) => [x.type, x.value])
  );
  const date = `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
  const h24 = Number(p.hour) % 24;
  const h12 = h24 % 12 || 12;
  return withTime ? `${date}, ${h12}:${p.minute} ${h24 < 12 ? "AM" : "PM"}` : date;
}

// Same pastel scheme as the Tickets page: bar = strong colour, pill = pastel.
const STATE_STYLES = {
  Open: { bar: "#2563EB", bg: "#DBEAFE", fg: "#1E40AF" },
  "In Progress": { bar: "#D97706", bg: "#FEF3C7", fg: "#92400E" },
  Overdue: { bar: "#DC2626", bg: "#FEE2E2", fg: "#991B1B" },
  "Closed (In Time)": { bar: "#16A34A", bg: "#D1FAE5", fg: "#065F46" },
  "Closed Late": { bar: "#EA580C", bg: "#FFEDD5", fg: "#9A3412" },
  Closed: { bar: "#4B5563", bg: "#E5E7EB", fg: "#374151" },
};
const PRIORITY_STYLES = {
  Critical: { bg: "#FEE2E2", fg: "#991B1B" },
  Medium: { bg: "#DBEAFE", fg: "#1E40AF" },
  Low: { bg: "#F3F4F6", fg: "#374151" },
};

const pill = (text, { bg, fg }) =>
  `<span style="display:inline-block; background:${bg}; color:${fg}; font-size:12px; font-weight:bold; padding:3px 10px; border-radius:12px; white-space:nowrap;">${esc(text)}</span>`;

const who = (name, designation) =>
  `${esc(name || "")}${designation ? ` <span style="color:#6B7280;">· ${esc(designation)}</span>` : ""}`;

// One "label | value" line in the details list; skipped when there's no value.
const detail = (label, value) =>
  value
    ? `<tr>
        <td style="padding:6px 12px 6px 0; color:#6B7280; font-size:13px; width:140px; vertical-align:top; white-space:nowrap;">${label}</td>
        <td style="padding:6px 0; font-size:14px; color:#111827; vertical-align:top;">${value}</td>
      </tr>`
    : "";

const ROLE_LABELS = { Assignee: "Admin", Requester: "Requester", CC: "CC" };

function updatesSection(ticket) {
  const entries = (ticket.updates || []).map((u) => ({
    by: who(u.author_name, u.author_designation),
    role: ROLE_LABELS[u.author_role] || "",
    at: fmtDateTime(u.created_at),
    status: u.status,
    remark: u.remark,
  }));
  // Older tickets carry a single remark from before updates existed.
  if (!entries.length && ticket.remarks) entries.push({ by: "Admin", role: "", at: "", status: "", remark: ticket.remarks });
  if (!entries.length) return "";

  const rows = entries
    .map((e) => `
      <tr><td style="padding:0 0 12px;">
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          <tr><td style="border-left:3px solid #A78BFA; background:#F9FAFB; padding:10px 14px;">
            <div style="font-size:13px; color:#374151;">
              <b>${e.by}</b>${e.role ? ` <span style="color:#6B7280;">(${e.role})</span>` : ""}${e.at ? ` <span style="color:#9CA3AF;">· ${e.at}</span>` : ""}
            </div>
            ${e.status ? `<div style="margin-top:6px; font-size:13px;">Status changed to ${pill(e.status, STATE_STYLES[e.status] || STATE_STYLES.Closed)}</div>` : ""}
            ${e.remark ? `<div style="margin-top:6px; font-size:14px; color:#111827;">${multiline(e.remark)}</div>` : ""}
          </td></tr>
        </table>
      </td></tr>`)
    .join("");

  return `
    <tr><td style="padding:8px 28px 4px; font-size:13px; font-weight:bold; color:#6B7280; text-transform:uppercase; letter-spacing:0.5px;">Updates</td></tr>
    <tr><td style="padding:4px 28px 8px;"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows}</table></td></tr>`;
}

function scoreValue(label, score) {
  if (score === null) return "";
  const st = STATE_STYLES[label] || STATE_STYLES.Closed;
  if (score === 0) return `<b style="color:${st.fg};">0</b> <span style="color:#6B7280;">(done in time)</span>`;
  const days = -score;
  return `<b style="color:${st.fg};">${score}</b> <span style="color:#6B7280;">(${days} working day${days === 1 ? "" : "s"} late)</span>`;
}

module.exports = (ticket, headline, attachmentUrl) => {
  const { label, score } = ticketScore(ticket);
  // Pill shows the scored state (Overdue / Closed Late / …) when there is
  // one, otherwise the plain status (Open / In Progress / Closed).
  const state = STATE_STYLES[label] ? label : ticket.status || "Open";
  const st = STATE_STYLES[state] || STATE_STYLES.Open;
  const attachment = ticket.attachment_link || attachmentUrl;
  const done = ticket.done_date;

  return `
  <html>
  <body style="margin:0; padding:0; background:#F3F4F6; font-family:Arial, Helvetica, sans-serif; color:#111827; line-height:1.5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#F3F4F6; border-collapse:collapse;">
      <tr><td align="center" style="padding:24px 12px;">
        <table width="640" cellpadding="0" cellspacing="0" style="max-width:640px; width:100%; background:#FFFFFF; border:1px solid #E5E7EB; border-radius:8px; border-collapse:separate; overflow:hidden;">

          <!-- Status bar -->
          <tr><td style="background:${st.bar}; padding:14px 28px; color:#FFFFFF;">
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
              <tr>
                <td style="font-size:16px; font-weight:bold; color:#FFFFFF;">${esc(ticket.ticket_id)}</td>
                <td align="right" style="font-size:14px; font-weight:bold; color:#FFFFFF;">${esc(state)}</td>
              </tr>
            </table>
          </td></tr>

          <!-- What happened -->
          <tr><td style="padding:20px 28px 0; font-size:14px; color:#374151;">${esc(headline)}</td></tr>

          <!-- The request -->
          <tr><td style="padding:16px 28px 0;">
            <div style="font-size:18px; font-weight:bold; color:#111827;">${esc(ticket.title)}</div>
            ${ticket.priority ? `<div style="margin-top:8px;">${pill(`${ticket.priority} priority`, PRIORITY_STYLES[ticket.priority] || PRIORITY_STYLES.Low)}</div>` : ""}
          </td></tr>
          ${ticket.description ? `
          <tr><td style="padding:14px 28px 0;">
            <div style="background:#F9FAFB; border:1px solid #E5E7EB; border-radius:6px; padding:12px 14px; font-size:14px; color:#1F2937;">${multiline(ticket.description)}</div>
          </td></tr>` : ""}

          <!-- Details -->
          <tr><td style="padding:18px 28px 8px;">
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; border-top:1px solid #E5E7EB; padding-top:8px;">
              ${detail("Raised by", who(ticket.raised_by_name, ticket.raised_by_designation))}
              ${detail("Assigned to", ticket.assigned_to_name ? who(ticket.assigned_to_name, ticket.assigned_to_designation) : "")}
              ${detail("Raised on", fmtDateTime(ticket.createdAt))}
              ${detail("Action needed by", ticket.plan_date ? `<b>${fmtDateTime(ticket.plan_date, !!ticket.plan_time)}</b>` : "")}
              ${detail("Done on", done ? `${fmtDateTime(done)} <span style="color:#6B7280;">(${esc(formatTurnaround(ticket.createdAt, done))})</span>` : "")}
              ${detail("Score", scoreValue(label, score))}
              ${detail("Attachment", attachment ? `<a href="${esc(attachment)}" target="_blank" style="color:#2563EB;">View attachment</a>` : "")}
              ${detail("CC", ticket.cc?.length ? `<span style="color:#374151;">${esc(ticket.cc.join(", "))}</span>` : "")}
            </table>
          </td></tr>

          ${updatesSection(ticket)}

          <!-- Footer -->
          <tr><td style="padding:16px 28px 22px; border-top:1px solid #E5E7EB; font-size:12px; color:#6B7280;">
            To add a remark or change the status, open the ticket in the portal — replies to this email are not recorded on the ticket.<br/><br/>
            <span style="color:#374151;">Thanks &amp; Regards,<br/><b>Brisk Olive Admin Team</b></span>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
  </html>`;
};
