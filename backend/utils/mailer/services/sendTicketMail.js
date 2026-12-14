const sendMail = require("../../sendMail");
const MAIL = require("../constants/mailRecipients");
const ticketTemplate = require("../templates/ticketTemplate");
const { getOffDays } = require("../../workCalendar");

// The portal admin's own mailbox is also EMAIL_USER (the account these
// emails send from) — never list it as a recipient.
const EXCLUDE_EMAIL = "software.developer@briskolive.com";

// Every mail on a ticket (raised, status change, remark) goes into ONE email
// thread: the first mail carries a fixed Message-ID derived from the ticket,
// and every later mail replies to it (In-Reply-To / References) with the
// same "Re:" subject, which is what Gmail/Outlook use to thread messages.
const threadId = (ticket) => `<ticket-${ticket._id}@briskolive.com>`;

// This mail's number in the ticket's thread ("1 · New ticket", "2 · Update").
// Counted on the ticket (mail_count). A ticket raised before the counter
// existed starts from the mails it has already had: the New mail plus one
// per earlier update (hasEntry: this mail's own update is already in
// ticket.updates). Never blocks the mail — falls back to that estimate.
async function nextMailNumber(ticket, kind, hasEntry) {
  const already = kind === "new" ? 0 : (ticket.updates?.length || 0) + (hasEntry ? 0 : 1);
  try {
    const Ticket = require("../../../models/Ticket");
    await Ticket.updateOne({ _id: ticket._id, mail_count: { $in: [null, 0] } }, { $set: { mail_count: already } });
    const t = await Ticket.findOneAndUpdate({ _id: ticket._id }, { $inc: { mail_count: 1 } }, { new: true, projection: { mail_count: 1 } }).lean();
    return t?.mail_count || already + 1;
  } catch (err) {
    console.error("Ticket mail number:", err.message);
    return already + 1;
  }
}

// The portal's Tickets page; ?ticket= opens that ticket.
const APP_URL = () =>
  (process.env.RMS_APP_URL || process.env.TRAVEL_APP_URL || "http://3.110.162.1:3004").replace(/\/$/, "");

// kind: "new" | "update" | "closed" — see templates/ticketTemplate.js, which
// also takes update / actor / addedCc. actorEmail: whoever triggered the
// mail; the mail goes To the other side (raiser acts → admin, otherwise →
// raiser) and everyone else in the chain is CC'd (admin, raiser, ticket CCs
// Management and DA Automation), so all of them stay in the same thread.
module.exports = async (ticket, { kind = "update", actorEmail = "", ...event }) => {
  const isNew = kind === "new";
  const lower = (e) => String(e || "").trim().toLowerCase();
  const raiser = lower(ticket.raised_by_email);
  const admins = MAIL.ADMIN.map(lower);
  const actorIsRaiser = raiser && lower(actorEmail) === raiser;

  let to = actorIsRaiser || !raiser || raiser === EXCLUDE_EMAIL ? admins : [raiser];
  // DA Automation is CC'd on every ticket mail, like renewals and travel.
  const everyone = [...admins, raiser, ...(ticket.cc || []).map(lower), ...MAIL.MANAGEMENT.map(lower), ...MAIL.AUTOMATION.map(lower)];
  const cc = [...new Set(everyone)].filter((e) => e && e !== EXCLUDE_EMAIL && !to.includes(e));
  to = to.filter((e) => e !== EXCLUDE_EMAIL);

  // The subject saved at raise time; tickets raised before it existed keep
  // their original "Ticket TKT-0126: title" subject so their thread holds.
  const subject = ticket.mail_subject || `Ticket ${ticket.ticket_id}: ${ticket.title}`;
  const portalUrl = `${APP_URL()}/tickets?ticket=${ticket._id}`;

  // Loads the admin's off days so the card's score skips them.
  await getOffDays();

  const seq = await nextMailNumber(ticket, kind, !!event.update);

  return sendMail({
    to: to.join(","),
    cc,
    subject: isNew ? subject : `Re: ${subject}`,
    html: ticketTemplate(ticket, { ...event, kind, portalUrl, seq }),
    ...(isNew
      ? { messageId: threadId(ticket) }
      : { inReplyTo: threadId(ticket), references: [threadId(ticket)] }),
  });
};
