const { sendInThread } = require("../renewalThread");
const MAIL     = require("../constants/mailRecipients");
const template = require("../templates/renewalReminder3Template");

module.exports = async (renewal) => {
  // compute score at send time
  const today   = new Date(); today.setHours(0,0,0,0);
  const endDate = new Date(renewal.end_date); endDate.setHours(0,0,0,0);
  const daysOverdue = Math.round((today - endDate) / 86400000);
  const score = daysOverdue > 0 ? -daysOverdue : 0;

  return await sendInThread(renewal, {
    to: [
      ...MAIL.ADMIN,
      ...MAIL.MANAGEMENT,
    ].join(","),

    cc: [
      ...MAIL.AUTOMATION,
      renewal.email,
    ]
      .filter(Boolean)
      .join(","),


    html: template(renewal, score),
  });
};