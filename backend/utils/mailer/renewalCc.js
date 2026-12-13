// CC line for every renewal email (created, renewal updated, 1st / 2nd /
// final reminder, discontinued). Always: DA Automation (MAIL.AUTOMATION),
// whoever the mail type adds (Management, renewer, user) and everyone in
// the item's "CC To" field (cc_recipients). Duplicates and anyone already in
// To are dropped, ignoring case.
const MAIL = require("./constants/mailRecipients");

const lower = (e) => String(e || "").trim().toLowerCase();

module.exports = function renewalCc(renewal, { to = "", extra = [] } = {}) {
  const toList = String(to).split(",").map(lower);
  const ccTo = Array.isArray(renewal?.cc_recipients) ? renewal.cc_recipients.map((c) => c?.email) : [];
  const seen = new Set(toList);
  return [...MAIL.AUTOMATION, ...extra, ...ccTo]
    .map((e) => String(e || "").trim())
    .filter((e) => e && !seen.has(lower(e)) && seen.add(lower(e)))
    .join(",");
};
