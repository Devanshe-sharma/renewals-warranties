// One email thread per renewal period of an item, like tickets
// (see services/sendTicketMail.js):
//   - a NEW thread starts when the item is added, or when a renewal is
//     recorded (new expiry date) — the "Created" / "Renewal Updated" mails;
//   - every other mail for that period (1st / 2nd / final reminders,
//     discontinued) replies into it: In-Reply-To / References pointing at the
//     thread's first mail, and the same "Re:" subject, which is what
//     Gmail/Outlook use to group messages.
// The thread's Message-ID and subject are kept on the item (mail_thread_id,
// mail_thread_subject). An item that has none yet (added before threading)
// starts its thread with its next mail.
const sendMail = require("../sendMail");
const Newrenewal = require("../../models/Newrenewal");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDate(d) {
  if (!d) return "";
  const [y, m, day] = new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-");
  return `${day} ${MONTHS[Number(m) - 1]} ${y}`;
}

// Each period gets its own subject (its expiry date), so a new period never
// merges into the previous period's thread.
const threadSubject = (renewal) =>
  `Renewal ${renewal.item_id}: ${renewal.item_name}${renewal.end_date ? ` (expires ${fmtDate(renewal.end_date)})` : ""}`;

const newThreadId = (renewal) =>
  `<renewal-${renewal._id}-${Date.now()}@briskolive.com>`;

async function saveThread(renewal, id, subject) {
  await Newrenewal.updateOne(
    { _id: renewal._id },
    { $set: { mail_thread_id: id, mail_thread_subject: subject } }
  );
}

// Starts a new thread for the item's current period.
async function sendNewThread(renewal, mail) {
  const id = newThreadId(renewal);
  const subject = threadSubject(renewal);
  const result = await sendMail({ ...mail, subject, messageId: id });
  if (result?.success) await saveThread(renewal, id, subject);
  return result;
}

// Replies into the item's current thread (or starts one if it has none).
async function sendInThread(renewal, mail) {
  const fresh = await Newrenewal.findById(renewal._id).select("mail_thread_id mail_thread_subject").lean();
  if (!fresh?.mail_thread_id) return sendNewThread(renewal, mail);
  return sendMail({
    ...mail,
    subject: `Re: ${fresh.mail_thread_subject}`,
    inReplyTo: fresh.mail_thread_id,
    references: [fresh.mail_thread_id],
  });
}

module.exports = { sendNewThread, sendInThread };
