const { sendNewThread } = require("../renewalThread");
const MAIL       = require("../constants/mailRecipients");
const renewalCc = require("../renewalCc");
const template   = require("../templates/renewalUpdateCreatedTemplate");

module.exports = async (renewal, event) => {
  const to = MAIL.ADMIN.join(",");

  return await sendNewThread(renewal, {
    to,
    // DA Automation + this mail's people + the item's "CC To" list (see renewalCc.js).
    cc: renewalCc(renewal, { to, extra: [...MAIL.MANAGEMENT, renewal.renewer_email, renewal.email] }),
    html: template(renewal, event),
  });
};