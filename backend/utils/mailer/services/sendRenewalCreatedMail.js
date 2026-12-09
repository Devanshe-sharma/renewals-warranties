const { sendNewThread } = require("../renewalThread");

const MAIL = require("../constants/mailRecipients");

const renewalCreatedTemplate = require("../templates/renewalCreatedTemplate");

module.exports = async (renewal) => {

  return await sendNewThread(renewal, {

    to: MAIL.ADMIN.join(","),

    cc: [
      ...MAIL.MANAGEMENT,
      ...MAIL.AUTOMATION,
      renewal.email,
    ]
      .filter(Boolean)
      .join(","),


    html: renewalCreatedTemplate(renewal),

  });

};
