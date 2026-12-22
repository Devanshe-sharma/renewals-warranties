// Sends a short-notice ticket (raised less than 24 hours before its plan
// date/time) to HR-Forms, which files a Timeliness escalation against the
// raiser on its Escalations dashboard. Nothing about it is shown in this app.
//
// HR-Forms dedupes by ticket id, so calling this again for the same ticket
// is safe — the hourly cron (cron/ticketEscalationCron.js) relies on that.
const Ticket = require("../models/Ticket");
const MAIL = require("./mailer/constants/mailRecipients");

async function reportTicketEscalation(ticket) {
  const url = process.env.HR_TICKET_ESCALATION_URL;
  const key = process.env.HR_TICKET_ESCALATION_API_KEY;
  if (!url || !key) {
    throw new Error("HR_TICKET_ESCALATION_URL / HR_TICKET_ESCALATION_API_KEY not set");
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({
      ticketId: ticket.ticket_id,
      title: ticket.title,
      priority: ticket.priority,
      planAt: ticket.plan_date,
      raisedAt: ticket.createdAt,
      raisedByEmail: ticket.raised_by_email,
      raisedByName: ticket.raised_by_name,
      // Why less than 24 hours' notice was given, when the raiser said
      // (e.g. HR-Forms Joining Kit for a last-minute joining). '' otherwise.
      shortNoticeReason: ticket.short_notice_reason || "",
      // The escalation is raised by the ticket admin (admin@ — HR-Forms
      // resolves it to whoever holds that mailbox now, e.g. Ranjeet).
      adminEmail: MAIL.ADMIN[0],
    }),
  });

  const data = await res.json().catch(() => ({}));

  // 422: the raiser has no HR-Forms employee record — retrying won't help,
  // so mark it handled with no case number rather than retry forever.
  if (res.status === 422) {
    console.warn(`HR escalation for ${ticket.ticket_id} skipped: ${data.error || "raiser not found in HR-Forms"}`);
    await Ticket.updateOne({ _id: ticket._id }, { hr_escalated_at: new Date(), hr_escalation_case: "" });
    return null;
  }
  if (!res.ok || !data.success) {
    throw new Error(`HR-Forms responded with ${res.status}${data.error ? `: ${data.error}` : ""}`);
  }

  await Ticket.updateOne(
    { _id: ticket._id },
    { hr_escalated_at: new Date(), hr_escalation_case: data.caseNumber || "" }
  );
  return data.caseNumber || "";
}

module.exports = { reportTicketEscalation };
