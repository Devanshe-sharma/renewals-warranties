// Sends a short-notice travel request (submitted less than a month before
// departure) to HR-Forms, which files a Timeliness escalation against
// whoever filled the form, raised by the Admin. Same HR-Forms endpoint and
// key as ticket escalations (utils/hrTicketEscalation.js), with kind "travel".
//
// HR-Forms dedupes by travel id, so calling this again is safe — the hourly
// cron (cron/ticketEscalationCron.js) retries until it's accepted.
const TravelRequest = require("../models/TravelRequest");
const MAIL = require("./mailer/constants/mailRecipients");

function nameOf(t) {
  const created = (t.activity || []).find((a) => a.action === "created");
  return created?.by_name || t.employee || "";
}

async function reportTravelEscalation(t, filledByName) {
  const url = process.env.HR_TICKET_ESCALATION_URL;
  const key = process.env.HR_TICKET_ESCALATION_API_KEY;
  if (!url || !key) {
    throw new Error("HR_TICKET_ESCALATION_URL / HR_TICKET_ESCALATION_API_KEY not set");
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({
      kind: "travel",
      ticketId: t.travel_id,
      title: `${t.from} to ${t.to}`,
      planAt: t.departureAt,
      raisedAt: t.createdAt,
      raisedByEmail: t.createdBy || t.employeeEmail,
      raisedByName: filledByName || nameOf(t),
      adminEmail: MAIL.ADMIN[0],
    }),
  });

  const data = await res.json().catch(() => ({}));

  // 422: no HR-Forms employee record for whoever filled it — retrying won't
  // help, so mark it handled with no case number.
  if (res.status === 422) {
    console.warn(`HR escalation for ${t.travel_id} skipped: ${data.error || "employee not found in HR-Forms"}`);
    await TravelRequest.updateOne({ _id: t._id }, { hrEscalatedAt: new Date(), hrEscalationCase: "" });
    return null;
  }
  if (!res.ok || !data.success) {
    throw new Error(`HR-Forms responded with ${res.status}${data.error ? `: ${data.error}` : ""}`);
  }

  await TravelRequest.updateOne(
    { _id: t._id },
    { hrEscalatedAt: new Date(), hrEscalationCase: data.caseNumber || "" }
  );
  return data.caseNumber || "";
}

module.exports = { reportTravelEscalation };
