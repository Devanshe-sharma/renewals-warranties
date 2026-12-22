const cron = require("node-cron");
const Ticket = require("../models/Ticket");
const TravelRequest = require("../models/TravelRequest");
const { reportTicketEscalation } = require("../utils/hrTicketEscalation");
const { reportTravelEscalation } = require("../utils/hrTravelEscalation");

// Retries short-notice tickets and travel requests that HR-Forms hasn't accepted yet (it was
// down, or the call failed when the ticket was raised). Hourly, same as the
// travel escalation cron.
async function retryTicketEscalations() {
  // Tickets with a short-notice reason are never escalated (see utils/createTicket.js).
  const pending = await Ticket.find({ short_notice: true, hr_escalated_at: null, short_notice_reason: { $in: [null, ''] } });
  for (const t of pending) {
    try {
      await reportTicketEscalation(t);
    } catch (err) {
      console.error(`HR escalation retry for ${t.ticket_id} failed:`, err.message);
    }
  }
  const travel = await TravelRequest.find({ shortNotice: true, hrEscalatedAt: null });
  for (const t of travel) {
    try {
      await reportTravelEscalation(t);
    } catch (err) {
      console.error(`HR escalation retry for ${t.travel_id} failed:`, err.message);
    }
  }
}

cron.schedule("15 * * * *", () => {
  retryTicketEscalations().catch((err) => console.error("Ticket escalation cron failed:", err));
});

console.log("🎫 Ticket escalation cron loaded");

module.exports = { retryTicketEscalations };
