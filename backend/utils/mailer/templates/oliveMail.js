// Shared building blocks for the Brisk Olive notification emails (tickets,
// travel): colours, IST date formatting, the badge pill, label/value rows,
// tiles, the numbered top line and the card layout. From the "TKT-0126 email
// trail" mockup (Dec 2026).
//
// Email-safe HTML: tables + inline styles only (Gmail / Outlook strip <style>).

const C = {
  text: "#1E1D16",
  muted: "#6B6A5E",
  border: "#D9D8CC",
  soft: "#F5F4EE",
  olive: "#5F7A12",
  oliveText: "#4E6610",
  oliveSoft: "#EEF3D5",
  late: "#B5532A",
  lateSoft: "#FBE9DF",
};
const FONT = "Roboto, Arial, Helvetica, sans-serif";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const multiline = (s) => esc(s).replace(/\r?\n/g, "<br/>");

// IST parts of a moment. The 12-hour clock is built by hand: en-GB's hour12
// writes noon / midnight as "0:19 pm".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function istParts(d) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "numeric",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(d)).map((x) => [x.type, x.value])
  );
  const h24 = Number(p.hour) % 24;
  return {
    day: `${p.weekday} ${p.day} ${MONTHS[Number(p.month) - 1]}`, // "Fri 11 Dec"
    weekday: p.weekday,
    time: `${h24 % 12 || 12}:${p.minute} ${h24 < 12 ? "am" : "pm"}`, // "10:30 am"
  };
}
// "Fri 11 Dec, 10:30 am" (or "Fri 11 Dec" without the time).
const fmtWhen = (d, withTime = true) => {
  if (!d) return "";
  const p = istParts(d);
  return withTime ? `${p.day}, ${p.time}` : p.day;
};

// "13 minutes" / "12 hours" / "3 days" — rounded, for badges.
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function gap(ms) {
  const min = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (min < 60) return plural(min, "minute");
  const hours = Math.round(min / 60);
  if (hours < 48) return plural(hours, "hour");
  return plural(Math.round(hours / 24), "day");
}

function pill(text, late) {
  const [bg, fg] = late ? [C.late, "#FFFFFF"] : [C.soft, C.text];
  return `<span style="display:inline-block; background:${bg}; color:${fg}; padding:3px 10px; border-radius:4px; font-size:13px; font-weight:500; white-space:nowrap;">${esc(text)}</span>`;
}

const who = (name, designation) => esc(designation ? `${name}, ${designation}` : name || "");

// "label | value" rows; rows without a value are left out.
function rows(list, labelWidth = 110) {
  const body = list
    .filter(([, v]) => v)
    .map(([label, value]) => `
      <tr>
        <td width="${labelWidth}" style="width:${labelWidth}px; padding:5px 12px 5px 0; font-size:14px; color:${C.muted}; vertical-align:top;">${label}</td>
        <td style="padding:5px 0; font-size:14px; color:${C.text}; vertical-align:top;">${value}</td>
      </tr>`)
    .join("");
  return body ? `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${body}</table>` : "";
}

const section = (html, top = 18) => (html ? `<tr><td style="padding:${top}px 0 0;">${html}</td></tr>` : "");
const ruled = (html) => (html ? `<div style="border-top:1px solid ${C.border}; padding-top:14px;">${html}</div>` : "");

function button(url, outline, label = "Open ticket in portal") {
  if (!url) return "";
  const style = outline
    ? `border:1px solid ${C.olive}; color:${C.oliveText}; background:#FFFFFF; padding:10px 20px;`
    : `background:${C.olive}; color:#FFFFFF; padding:11px 20px;`;
  return `<a href="${esc(url)}" target="_blank" style="display:inline-block; ${style} text-decoration:none; font-size:15px; font-weight:500; border-radius:6px;">${esc(label)}</a>`;
}

const textBlock = (label, value) =>
  value
    ? ruled(`<div style="font-size:13px; color:${C.muted}; margin-bottom:4px;">${label}</div><div style="font-size:15px; color:${C.text};">${multiline(value)}</div>`)
    : "";

function tile(label, when, late) {
  const p = istParts(when);
  const [bg, labelColor, sub] = late ? [C.lateSoft, C.text, C.text] : [C.soft, C.muted, C.muted];
  return `<td width="32%" style="background:${bg}; border-radius:6px; padding:10px 14px; vertical-align:top;">
      <div style="font-size:12px; color:${labelColor};">${esc(label)}</div>
      <div style="font-size:15px; font-weight:500; color:${C.text};">${p.day}</div>
      <div style="font-size:13px; color:${sub};">${p.time}</div>
    </td>`;
}

const tiles = (list) => `
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
        <tr>${list.filter(Boolean).join(`<td width="8" style="width:8px; font-size:0;">&nbsp;</td>`)}</tr>
      </table>`;

// Big headline + muted line under it ("Raised by …").
const headline = (title, sub) => `
      <div style="font-size:22px; font-weight:700; line-height:1.3; color:${C.text};">${esc(title)}</div>
      <div style="margin-top:6px; font-size:14px; color:${C.muted};">${sub}</div>`;

// Grey box: small label, big value, optional note on the right.
const keyDate = (label, value, note) => `
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate; background:${C.soft}; border-radius:6px;">
        <tr>
          <td style="padding:14px 18px;">
            <div style="font-size:13px; color:${C.muted};">${esc(label)}</div>
            <div style="font-size:20px; font-weight:700; color:${C.text};">${esc(value)}</div>
          </td>
          <td align="right" style="padding:14px 18px; font-size:14px; color:${C.muted};">${esc(note)}</td>
        </tr>
      </table>`;

// The line above the card: "1 · New ticket · New · Critical · due …" on the
// left (this mail's number in the thread, what it is, its summary) and when
// it was sent on the right — as in the TKT-0126 mockup.
function topLine(top, preheader) {
  if (!top) return "";
  const when = fmtWhen(top.at || new Date());
  return `
      <tr><td align="center" style="padding:24px 12px 0;">
        <table width="600" cellpadding="0" cellspacing="0" style="width:100%; max-width:600px; border-collapse:collapse;">
          <tr>
            <td style="font-size:13px; color:${C.muted}; padding:0 0 10px;"><b style="color:${C.text};">${top.seq ? `${top.seq} · ` : ""}${esc(top.label)}</b> · ${esc(preheader)}</td>
            <td align="right" style="font-size:13px; color:${C.muted}; padding:0 0 10px 12px; white-space:nowrap; vertical-align:top;">${esc(when)}</td>
          </tr>
        </table>
      </td></tr>`;
}

// head: the card's top-left line ("TKT-0126 · <b>Critical</b>"), already HTML.
// cta: the button HTML (see button()). footer: text before the team name.
function layout({ head, preheader, badge, content, cta, footer, top }) {
  // Invisible filler so the inbox preview shows only the preheader.
  const filler = "&#847;&zwnj;&nbsp;".repeat(60);
  // Roboto loads where the mail client allows web fonts (Apple Mail, iOS);
  // elsewhere the font stack falls back to Arial.
  return `<!doctype html>
  <html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap">
  </head>
  <body style="margin:0; padding:0; background:#FFFFFF; font-family:${FONT}; color:${C.text}; font-size:15px; line-height:1.55;">
    <div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:#FFFFFF;">${esc(preheader)}${filler}</div>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; background:#FFFFFF;">
      ${topLine(top, preheader)}
      <tr><td align="center" style="padding:${top ? "0" : "24px"} 12px 24px;">
        <table width="600" cellpadding="0" cellspacing="0" style="width:100%; max-width:600px; border:1px solid ${C.border}; border-radius:8px; border-collapse:separate;">
          <tr><td style="padding:26px 30px;">
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
              <tr><td>
                <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                  <tr>
                    <td style="font-size:13px; color:${C.muted};">${head}</td>
                    <td align="right">${pill(badge.text, badge.late)}</td>
                  </tr>
                </table>
              </td></tr>
              ${content}
              ${section(cta)}
              <tr><td style="padding:18px 0 0;">
                <div style="border-top:1px solid ${C.border}; padding-top:12px; font-size:12px; color:${C.muted};">${footer} Brisk Olive Admin Team</div>
              </td></tr>
            </table>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
  </html>`;
}

module.exports = {
  C, esc, multiline, istParts, fmtWhen, plural, gap, pill, who, rows, section, ruled,
  button, textBlock, tile, tiles, headline, keyDate, topLine, layout,
};
