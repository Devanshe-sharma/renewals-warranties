const { sendInThread } = require("../renewalThread");

const MAIL = require("../constants/mailRecipients");

const template = require("../templates/renewalReminder1Template");

module.exports = async (renewal) => {

  return await sendInThread(renewal, {

    to: MAIL.ADMIN.join(","),

    cc: [
      ...MAIL.AUTOMATION,
      renewal.email,
    ]
      .filter(Boolean)
      .join(","),


    html: template(renewal),

  });

};