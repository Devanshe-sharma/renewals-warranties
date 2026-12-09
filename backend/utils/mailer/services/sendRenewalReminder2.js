const { sendInThread } = require("../renewalThread");

const MAIL = require("../constants/mailRecipients");

const template = require("../templates/renewalReminder2Template");


module.exports = async (renewal) => {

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


    html: template(renewal),

  });

};