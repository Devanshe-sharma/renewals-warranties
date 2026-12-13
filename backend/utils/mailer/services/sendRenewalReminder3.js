const { sendInThread } = require("../renewalThread");
const MAIL     = require("../constants/mailRecipients");
const renewalCc = require("../renewalCc");
const template = require("../templates/renewalReminder3Template");

module.exports = async (renewal) => {
  // compute score at send time
  const today   = new Date(); today.setHours(0,0,0,0);
  const endDate = new Date(renewal.end_date); endDate.setHours(0,0,0,0);
  const daysOverdue = Math.round((today - endDate) / 86400000);
  const score = daysOverdue > 0 ? -daysOverdue : 0;

  const to = [...MAIL.ADMIN, ...MAIL.MANAGEMENT].join(",");

  return await sendInThread(renewal, {
    to,
    // DA Automation + this mail's people + the item's "CC To" list (see renewalCc.js).
    cc: renewalCc(renewal, { to, extra: [renewal.email] }),
    html: template(renewal, score),
  });
};