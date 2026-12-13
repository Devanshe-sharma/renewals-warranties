const { sendNewThread } = require("../renewalThread");

const MAIL = require("../constants/mailRecipients");
const renewalCc = require("../renewalCc");

const renewalCreatedTemplate = require("../templates/renewalCreatedTemplate");

module.exports = async (renewal) => {

  const to = MAIL.ADMIN.join(",");

  return await sendNewThread(renewal, {
    to,
    // DA Automation + this mail's people + the item's "CC To" list (see renewalCc.js).
    cc: renewalCc(renewal, { to, extra: [...MAIL.MANAGEMENT, renewal.email] }),
    html: renewalCreatedTemplate(renewal),

  });

};
