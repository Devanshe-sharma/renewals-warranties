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

// isNew: the ticket was just raised. actorEmail: whoever triggered the mail;
// the mail goes To the other side (raiser acts → admin, otherwise → raiser)
// and everyone else in the chain is CC'd (admin, raiser, ticket CCs and
// Management), so all of them stay in the same thread.
module.exports = async (ticket, { isNew = false, actorEmail = "", headline, attachmentUrl = "" }) => {
  const lower = (e) => String(e || "").trim().toLowerCase();
  const raiser = lower(ticket.raised_by_email);
  const admins = MAIL.ADMIN.map(lower);
  const actorIsRaiser = raiser && lower(actorEmail) === raiser;

  let to = actorIsRaiser || !raiser || raiser === EXCLUDE_EMAIL ? admins : [raiser];
  const everyone = [...admins, raiser, ...(ticket.cc || []).map(lower), ...MAIL.MANAGEMENT.map(lower)];
  const cc = [...new Set(everyone)].filter((e) => e && e !== EXCLUDE_EMAIL && !to.includes(e));
  to = to.filter((e) => e !== EXCLUDE_EMAIL);

  const subject = `Ticket ${ticket.ticket_id}: ${ticket.title}`;

  // Loads the admin's off days so the card's score skips them.
  await getOffDays();

  return sendMail({
    to: to.join(","),
    cc,
    subject: isNew ? subject : `Re: ${subject}`,
    html: ticketTemplate(ticket, headline, attachmentUrl),
    ...(isNew
      ? { messageId: threadId(ticket) }
      : { inReplyTo: threadId(ticket), references: [threadId(ticket)] }),
  });
};
