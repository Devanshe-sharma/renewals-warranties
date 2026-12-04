const cron = require("node-cron");
const Ticket = require("../models/Ticket");
const { reportTicketEscalation } = require("../utils/hrTicketEscalation");

// Retries short-notice tickets that HR-Forms hasn't accepted yet (it was
// down, or the call failed when the ticket was raised). Hourly, same as the
// travel escalation cron.
async function retryTicketEscalations() {
  const pending = await Ticket.find({ short_notice: true, hr_escalated_at: null });
  for (const t of pending) {
    try {
      await reportTicketEscalation(t);
    } catch (err) {
      console.error(`HR escalation retry for ${t.ticket_id} failed:`, err.message);
    }
  }
}

cron.schedule("15 * * * *", () => {
  retryTicketEscalations().catch((err) => console.error("Ticket escalation cron failed:", err));
});

console.log("🎫 Ticket escalation cron loaded");

module.exports = { retryTicketEscalations };
