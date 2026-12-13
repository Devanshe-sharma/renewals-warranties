const { sendInThread } = require("../renewalThread");

const MAIL = require("../constants/mailRecipients");
const renewalCc = require("../renewalCc");

const template = require("../templates/renewalReminder1Template");

module.exports = async (renewal) => {

  const to = MAIL.ADMIN.join(",");

  return await sendInThread(renewal, {
    to,
    // DA Automation + this mail's people + the item's "CC To" list (see renewalCc.js).
    cc: renewalCc(renewal, { to, extra: [renewal.email] }),
    html: template(renewal),

  });

};