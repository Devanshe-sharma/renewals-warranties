const { sendInThread } = require("../renewalThread");
const MAIL     = require("../constants/mailRecipients");
const template = require("../templates/renewalDiscontinuedTemplate");

module.exports = async (renewal) => {
  return await sendInThread(renewal, {
    to:      [...MAIL.ADMIN, ...(MAIL.MANAGEMENT || [])].join(","),
    cc:      [...MAIL.AUTOMATION, renewal.renewer_email, renewal.email]
               .filter(Boolean).join(","),
    html:    template(renewal),
  });
};