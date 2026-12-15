const fs = require("fs");
const path = require("path");
const baseSendMail = require("../../sendMail");
const MAIL = require("../constants/mailRecipients");

// Every travel mail CCs DA Automation (MAIL.AUTOMATION), like the renewal
// and ticket mails — once, and not if it's already in To.
const sendMail = (mail) => {
  const to = String(mail.to || "").toLowerCase().split(",").map((e) => e.trim());
  const cc = Array.isArray(mail.cc) ? mail.cc : String(mail.cc || "").split(",");
  return baseSendMail({ ...mail, cc: clean([...cc, ...MAIL.AUTOMATION]).filter((e) => !to.includes(e)) });
};
const travelTemplate = require("../templates/travelTemplate");

// Same rule as the ticket mails: the account these mails send from is never
// a recipient.
const EXCLUDE_EMAIL = "software.developer@briskolive.com";

// backend/uploads, where /api/uploads stores files.
const UPLOAD_DIR = path.join(__dirname, "..", "..", "..", "uploads");

const APP_URL = () => (process.env.TRAVEL_APP_URL || "http://3.110.162.1:3004").replace(/\/$/, "");

const clean = (list) =>
  [...new Set(list.filter(Boolean).map((e) => e.toLowerCase()))].filter((e) => e !== EXCLUDE_EMAIL);

// Every mail about one travel request (submitted, approved / rejected,
// booked / cancelled, reminders, escalations) goes into ONE email thread:
// the first mail carries a fixed Message-ID derived from the request, and
// every later mail replies to it (In-Reply-To / References) with the same
// "Re:" subject — what Gmail/Outlook use to thread. What each mail is about
// is said in its opening line, not the subject (a changed subject splits
// the thread).
const threadId = (t) => `<travel-${t._id}@briskolive.com>`;
const thread = (t, isFirst = false) => {
  const subject = `Travel Request ${t.travel_id}: ${t.employee} – ${t.from} → ${t.to}`;
  return isFirst
    ? { subject, messageId: threadId(t) }
    : { subject: `Re: ${subject}`, inReplyTo: threadId(t), references: [threadId(t)] };
};

const links = () => ({
  approvals: `${APP_URL()}/travel?tab=approvals`,
  admin: `${APP_URL()}/travel?tab=admin`,
  mine: `${APP_URL()}/travel?tab=mine`,
});

// This mail's number in the request's thread ("1 · New request", "2 ·
// Approved", …), counted on the request (mailCount). Requests from before
// the counter start from their activity log, roughly one mail per entry.
// Never blocks the mail.
async function nextMailNumber(t, isFirst) {
  const already = isFirst ? 0 : Math.max(1, (t.activity || []).length - 1);
  try {
    const TravelRequest = require("../../../models/TravelRequest");
    await TravelRequest.updateOne({ _id: t._id, mailCount: { $in: [null, 0] } }, { $set: { mailCount: already } });
    const r = await TravelRequest.findOneAndUpdate({ _id: t._id }, { $inc: { mailCount: 1 } }, { new: true, projection: { mailCount: 1 } }).lean();
    return r?.mailCount || already + 1;
  } catch (err) {
    console.error("Travel mail number:", err.message);
    return already + 1;
  }
}

// One travel mail of the given kind (see templates/travelTemplate.js).
async function send(t, kind, { to, cc = [], attachments, isFirst = false }) {
  const seq = await nextMailNumber(t, isFirst);
  return sendMail({
    to,
    cc,
    ...thread(t, isFirst),
    ...(attachments ? { attachments } : {}),
    html: travelTemplate(t, { kind, links: links(), seq }),
  });
}

// 1. New request → Manager (employee CC'd). No manager mailbox on record:
// route to Admin so it isn't silently stuck.
async function sendSubmittedToManager(t) {
  const to = clean([t.managerEmail]);
  if (!to.length) {
    return send(t, "noManager", { to: clean(MAIL.ADMIN).join(","), cc: clean([t.employeeEmail]), isFirst: true });
  }
  return send(t, "submitted", { to: to.join(","), cc: clean([t.employeeEmail]), isFirst: true });
}

// 2a. Manager approved → Admin (employee + manager CC'd).
async function sendApprovedToAdmin(t) {
  return send(t, "approved", { to: clean(MAIL.ADMIN).join(","), cc: clean([t.employeeEmail, t.managerEmail]) });
}

// 2b. Manager rejected → Employee.
async function sendRejectedToEmployee(t) {
  return send(t, "rejected", {
    to: clean([t.employeeEmail]).join(",") || clean(MAIL.ADMIN).join(","),
    cc: clean([t.managerEmail]),
  });
}

// 3. Admin booked / cancelled → Employee (manager CC'd). Ticket files go out
// as real mail attachments (only ones still on disk).
async function sendAdminOutcome(t) {
  const files = (t.bookingAttachments || [])
    .map((a) => ({ filename: a.name, path: path.join(UPLOAD_DIR, path.basename(a.url || "")) }))
    .filter((a) => fs.existsSync(a.path));
  return send(t, "outcome", {
    to: clean([t.employeeEmail]).join(",") || clean([t.managerEmail]).join(","),
    cc: clean([t.managerEmail, ...MAIL.ADMIN]),
    attachments: files,
  });
}

// 4. Reminders and escalations (from the hourly cron). Escalations go to
// the Management mailbox.
async function sendManagerReminder(t) {
  if (!t.managerEmail) return;
  return send(t, "managerReminder", { to: clean([t.managerEmail]).join(","), cc: clean([t.employeeEmail]) });
}

async function sendManagerEscalation(t) {
  return send(t, "managerEscalation", { to: clean(MAIL.MANAGEMENT).join(","), cc: clean([t.managerEmail, t.employeeEmail]) });
}

async function sendAdminReminder(t) {
  return send(t, "adminReminder", { to: clean(MAIL.ADMIN).join(",") });
}

async function sendAdminEscalation(t) {
  return send(t, "adminEscalation", {
    to: clean(MAIL.MANAGEMENT).join(","),
    cc: clean([...MAIL.ADMIN, t.managerEmail, t.employeeEmail]),
  });
}

module.exports = {
  sendSubmittedToManager,
  sendApprovedToAdmin,
  sendRejectedToEmployee,
  sendAdminOutcome,
  sendManagerReminder,
  sendManagerEscalation,
  sendAdminReminder,
  sendAdminEscalation,
};
