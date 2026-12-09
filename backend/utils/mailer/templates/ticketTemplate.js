// The one ticket email format (agreed with Management, Dec 2026), used for
// every mail on a ticket — raised, status changed, remark added — so the
// whole email thread shows the same up-to-date card each time.
const { ticketScore, formatTurnaround } = require("../../ticketScore");

const PRIORITY_COLOURS = { Critical: "#DC2626", Medium: "#1E40AF", Low: "#374151" };

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const multiline = (s) => esc(s).replace(/\r?\n/g, "<br/>");

// "04 Dec 2026 11:30 AM", always in IST (the server runs in UTC). The month
// is built by hand — some ICU versions abbreviate September as "Sept".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDateTime(d, withTime = true) {
  if (!d) return "—";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata", day: "2-digit", month: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true,
    }).formatToParts(new Date(d)).map((x) => [x.type, x.value])
  );
  const date = `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
  return withTime ? `${date} ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}` : date;
}

const person = (name, designation) =>
  `<b>${esc(name || "—")}</b>${designation ? `<br/>(${esc(designation)})` : ""}`;

const td = "border:1px solid #9CA3AF; padding:10px; vertical-align:top; font-size:14px;";
const th = `${td} font-weight:bold; width:120px;`;

function updatesHtml(ticket) {
  const updates = ticket.updates || [];
  if (!updates.length && !ticket.remarks) {
    return `<i style="color:#6B7280;">No remarks yet.</i>`;
  }
  // Older tickets carry a single remark from before the thread existed.
  const legacy = !updates.length && ticket.remarks
    ? `<p style="margin:0 0 10px;"><b>Assignee Remarks:</b><br/>${multiline(ticket.remarks)}</p>`
    : "";
  return legacy + updates
    .map((u) => {
      const who = `${esc(u.author_name)}${u.author_designation ? ` (${esc(u.author_designation)})` : ""}`;
      const label = u.author_role === "Assignee" ? "Assignee" : u.author_role === "Requester" ? "Requester Response" : "CC";
      return `<p style="margin:0 0 10px;">
        <b>${label}</b> — ${who}<br/>
        <span style="color:#6B7280; font-size:12px;">${fmtDateTime(u.created_at)}</span>
        ${u.status ? `<br/><b>Status → ${esc(u.status)}</b>` : ""}
        ${u.remark ? `<br/><span style="color:#5B21B6;">${multiline(u.remark)}</span>` : ""}
      </p>`;
    })
    .join("");
}

// The ticket's actual score in the last row. How it's worked out (working
// days after Action Needed By, etc.) stays in utils/ticketScore.js — the mail
// only shows the result.
const SCORE_COLOURS = { "Closed (In Time)": "#15803D", Overdue: "#B91C1C", "Closed Late": "#B91C1C" };

function scoreText(label, score, ticket) {
  if (score === null) return ticket.plan_date && label !== "Closed" ? "No score yet — within time" : "—";
  if (score === 0) return "0";
  const days = -score;
  return `${score} <span style="font-weight:normal; color:#6B7280;">(${days} working day${days === 1 ? "" : "s"} late)</span>`;
}

module.exports = (ticket, headline, attachmentUrl) => {
  const { label, score } = ticketScore(ticket);
  const turnaround = ticket.done_date ? formatTurnaround(ticket.createdAt, ticket.done_date) : "";
  const attachment = ticket.attachment_link || attachmentUrl;

  return `
  <html>
    <body style="font-family: Arial, sans-serif; color: #222; line-height: 1.5;">
      <p>${esc(headline)}</p>

      <table cellpadding="0" cellspacing="0" style="border-collapse: collapse; max-width: 720px;">
        <tr>
          <td style="${th}">Ticket ID</td>
          <td style="${td}">${esc(ticket.ticket_id)}</td>
          <td style="${td} color:${PRIORITY_COLOURS[ticket.priority] || "#222"}; font-weight:bold;">${esc(ticket.priority)}</td>
        </tr>
        <tr>
          <td style="${th}"></td>
          <td style="${td}">Raised By:<br/>${person(ticket.raised_by_name, ticket.raised_by_designation)}</td>
          <td style="${td}">Assigned To:<br/>${person(ticket.assigned_to_name, ticket.assigned_to_designation)}</td>
        </tr>
        <tr>
          <td style="${th}">Date &amp; Time</td>
          <td style="${td}">
            Raised At: <b>${fmtDateTime(ticket.createdAt)}</b><br/>
            Action Needed by: <b>${ticket.plan_date ? fmtDateTime(ticket.plan_date, !!ticket.plan_time) : "—"}</b>
          </td>
          <td style="${td}">
            Done by: <b>${ticket.done_date ? fmtDateTime(ticket.done_date) : "—"}</b>
            ${turnaround ? `<br/>${esc(turnaround)}` : ""}
            <br/>Status &amp; Score: <b>${esc(label)}${score !== null ? `; ${score}` : ""}</b>
          </td>
        </tr>
        <tr>
          <td style="${th}">Title</td>
          <td style="${td}">
            <b>${esc(ticket.title)}</b><br/><br/>
            ${multiline(ticket.description)}
          </td>
          <td style="${td}">
            <b>Status &amp; Remarks:</b><br/><br/>
            ${updatesHtml(ticket)}
          </td>
        </tr>
        <tr>
          <td style="${th}">Attachment &amp; CC</td>
          <td style="${td}">${attachment ? `<a href="${esc(attachment)}" target="_blank">View Attachment</a>` : "—"}</td>
          <td style="${td}">${ticket.cc?.length ? `CC: ${esc(ticket.cc.join(", "))}` : "—"}</td>
        </tr>
        <tr>
          <td style="${th}">Status &amp; Score</td>
          <td style="${td} font-weight:bold; color:${SCORE_COLOURS[label] || "#222"};">${esc(label)}</td>
          <td style="${td} font-weight:bold; color:${SCORE_COLOURS[label] || "#222"};">${scoreText(label, score, ticket)}</td>
        </tr>
      </table>

      <p style="margin-top: 20px; color:#6B7280; font-size:12px;">
        To reply with a remark, open the ticket in the portal — replies to this email are not recorded on the ticket.
      </p>
      <p>Thanks &amp; Regards<br/><b>Brisk Olive Admin Team</b></p>
    </body>
  </html>`;
};
