const { sendNewThread } = require("../renewalThread");
const MAIL       = require("../constants/mailRecipients");
const template   = require("../templates/renewalUpdateCreatedTemplate");

module.exports = async (renewal, event) => {
  return await sendNewThread(renewal, {
    to: MAIL.ADMIN.join(","),

    cc: [
      ...MAIL.MANAGEMENT,
      ...MAIL.AUTOMATION,
      renewal.renewer_email,
      renewal.email,
      ...(Array.isArray(renewal.cc_recipients)
        ? renewal.cc_recipients.map(c => c.email)
        : []),
    ]
      .filter(Boolean)
      .join(","),


    html: template(renewal, event),
  });
};