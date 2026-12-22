// API-key endpoints for other systems (dashboards, Sheets, other apps) — no
// login session. Each route names the env var holding its key; header:
// x-api-key: <key>
//
//   GET  /api/external/renewal-scores   read-only  EXTERNAL_SCORES_API_KEY
//   GET  /api/external/ticket-scores    read-only  EXTERNAL_SCORES_API_KEY
//   POST /api/external/tickets          creates    EXTERNAL_TICKET_CREATE_API_KEY
//
// The score routes return the same scores the app shows (renewal dashboard
// Score column, Tickets page Status & Score). See the comment on each route.
const express = require("express");
const router = express.Router();

const Newrenewal = require("../models/Newrenewal");
const Ticket = require("../models/Ticket");
const User = require("../models/User");
const { renewalScore } = require("../utils/renewalScore");
const { ticketScore } = require("../utils/ticketScore");
const { getOffDays } = require("../utils/workCalendar");
const { createTicket, priorityForPlan, istTime, lower, EMAIL_RE } = require("../utils/createTicket");

// Separate keys so the read-only scores key can't create tickets.
const requireKey = (envName) => (req, res, next) => {
  const expected = process.env[envName];
  if (!expected || req.get("x-api-key") !== expected) {
    return res.status(401).json({ success: false, error: "Invalid or missing API key" });
  }
  next();
};
const scoresKey = requireKey("EXTERNAL_SCORES_API_KEY");
const ticketCreateKey = requireKey("EXTERNAL_TICKET_CREATE_API_KEY");

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/external/renewal-scores
//   ?include=active (default: items not archived) | archived | all
//   ?status=overdue | due | not_yet_due
//   ?renewer=<name>   (case-insensitive exact match)
// → { success, as_of, summary: { items, overdue, due, not_yet_due, total_score },
//     renewers: [{ renewer, items, overdue, total_score }],
//     data: [{ item_id, item_name, category, subcategory, vendor, renewer, renewer_email,
//              user, department, start_date, end_date, reminder2_date, archived,
//              status, days_overdue, score }] }
router.get("/renewal-scores", scoresKey, async (req, res) => {
  try {
    const include = String(req.query.include || "active");
    const filter = include === "all" ? {} : include === "archived" ? { is_closed: true } : { is_closed: { $ne: true } };
    const items = await Newrenewal.find(filter)
      .select("item_id item_name category subcategory vendor renewer_name renewer_email emp_name email department start_date end_date reminder2_date is_closed")
      .sort({ item_id: 1 })
      .lean();

    const now = new Date();
    let data = items.map((r) => ({
      item_id: r.item_id,
      item_name: r.item_name,
      category: r.category || "",
      subcategory: r.subcategory || "",
      vendor: r.vendor || "",
      renewer: r.renewer_name || r.emp_name || "",
      renewer_email: r.renewer_email || r.email || "",
      user: r.emp_name || "",
      department: r.department || "",
      start_date: day(r.start_date),
      end_date: day(r.end_date),
      reminder2_date: day(r.reminder2_date),
      archived: !!r.is_closed,
      ...renewalScore(r, now),
    }));

    if (req.query.status) data = data.filter((r) => r.status === req.query.status);
    if (req.query.renewer) {
      const want = String(req.query.renewer).trim().toLowerCase();
      data = data.filter((r) => r.renewer.toLowerCase() === want);
    }

    const byRenewer = new Map();
    for (const r of data) {
      const key = r.renewer || "(none)";
      const row = byRenewer.get(key) || { renewer: key, items: 0, overdue: 0, total_score: 0 };
      row.items += 1;
      if (r.status === "overdue") row.overdue += 1;
      row.total_score += r.score;
      byRenewer.set(key, row);
    }

    res.json({
      success: true,
      as_of: now.toISOString(),
      summary: {
        items: data.length,
        overdue: data.filter((r) => r.status === "overdue").length,
        due: data.filter((r) => r.status === "due").length,
        not_yet_due: data.filter((r) => r.status === "not_yet_due").length,
        total_score: data.reduce((s, r) => s + r.score, 0),
      },
      renewers: [...byRenewer.values()].sort((a, b) => a.total_score - b.total_score),
      data,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/external/ticket-scores
//   ?from=YYYY-MM-DD&to=YYYY-MM-DD   raised between (IST days, inclusive)
//   ?label=Overdue | Closed (In Time) | Closed Late | Open | In Progress | Closed
//   ?status=Open | In Progress | Closed
//   ?raised_by=<email>
// Scores count working days only (the ticket admin's week-offs, holidays and
// leave from HR-Forms are skipped) — same as the Tickets page.
// → { success, as_of, summary: { tickets, open, overdue, closed_in_time, closed_late, total_score },
//     data: [{ ticket_id, title, priority, status, label, score, raised_by, raised_by_email,
//              raised_by_designation, assigned_to, raised_at, action_needed_by, done_at, cc }] }
router.get("/ticket-scores", scoresKey, async (req, res) => {
  try {
    const filter = {};
    const { from, to } = req.query;
    if ((from && !DATE.test(from)) || (to && !DATE.test(to))) {
      return res.status(400).json({ success: false, error: "from / to must be YYYY-MM-DD" });
    }
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(`${from}T00:00:00+05:30`);
      if (to) filter.createdAt.$lte = new Date(`${to}T23:59:59.999+05:30`);
    }
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.raised_by) filter.raised_by_email = String(req.query.raised_by).trim().toLowerCase();

    const [tickets, offDaysList] = await Promise.all([
      Ticket.find(filter).sort({ createdAt: -1 }).lean(),
      getOffDays(),
    ]);
    const offDays = new Set(offDaysList);
    const now = new Date();

    let data = tickets.map((t) => {
      const { label, score } = ticketScore(t, now, offDays);
      return {
        ticket_id: t.ticket_id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        label,
        score,
        raised_by: t.raised_by_name || "",
        raised_by_email: t.raised_by_email || "",
        raised_by_designation: t.raised_by_designation || "",
        assigned_to: t.assigned_to_name || "",
        raised_at: t.createdAt,
        action_needed_by: t.plan_date || null,
        done_at: t.done_date || null,
        cc: t.cc || [],
      };
    });
    if (req.query.label) data = data.filter((t) => t.label === req.query.label);

    const count = (l) => data.filter((t) => t.label === l).length;
    res.json({
      success: true,
      as_of: now.toISOString(),
      summary: {
        tickets: data.length,
        open: data.filter((t) => !["Closed", "Resolved"].includes(t.status)).length,
        overdue: count("Overdue"),
        closed_in_time: count("Closed (In Time)"),
        closed_late: count("Closed Late"),
        total_score: data.reduce((s, t) => s + (t.score || 0), 0),
      },
      data,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/external/tickets — another system raises an Admin ticket, e.g.
// HR-Forms's Joining Kit ticket during onboarding. Same as a ticket raised
// in the portal (number, mail thread, short-notice escalation), except the
// priority is picked from the notice given and the category is General.
//   body: { sourceRef,          required — idempotency key, e.g. "hr-onboarding:<id>:joining-kit"
//           title, description, required
//           planAt,             required — ISO instant, Action Needed By (must be in the future)
//           raisedByEmail,      required — the person raising it (gets the mails as requester)
//           raisedByName,       optional — defaults to the portal user's name / the email
//           cc,                 optional — array or comma-separated emails
//           shortNoticeReason } optional — why less than 24 hours' notice
// → 201 { success, created: true,  data: { _id, ticket_id, priority, status, short_notice, plan_date, source_ref } }
// → 200 { success, created: false, data: … }   a ticket with this sourceRef already exists
const summary = (t) => ({
  _id: t._id,
  ticket_id: t.ticket_id,
  priority: t.priority,
  status: t.status,
  short_notice: !!t.short_notice,
  short_notice_reason: t.short_notice_reason || "",
  plan_date: t.plan_date,
  source_ref: t.source_ref,
});

router.post("/tickets", ticketCreateKey, async (req, res) => {
  try {
    const b = req.body || {};
    const sourceRef = String(b.sourceRef || "").trim().slice(0, 200);
    const title = String(b.title || "").trim();
    const description = String(b.description || "").trim();
    const raisedByEmail = lower(b.raisedByEmail);
    if (!sourceRef || !title || !description) {
      return res.status(400).json({ success: false, error: "sourceRef, title and description are required" });
    }
    if (!EMAIL_RE.test(raisedByEmail)) {
      return res.status(400).json({ success: false, error: "raisedByEmail must be a valid email" });
    }

    const existing = await Ticket.findOne({ source_ref: sourceRef });
    if (existing) return res.json({ success: true, created: false, data: summary(existing) });

    const planAt = b.planAt ? new Date(b.planAt) : null;
    if (!planAt || Number.isNaN(planAt.getTime())) {
      return res.status(400).json({ success: false, error: "planAt must be an ISO date-time" });
    }
    if (planAt <= new Date()) {
      return res.status(400).json({ success: false, error: "planAt must be in the future" });
    }

    // Link it to the raiser's portal account when they have one, so it shows
    // under their own tickets; otherwise mark it as raised by the system.
    const user = await User.findOne({ email: raisedByEmail }).lean().catch(() => null);
    const name = String(b.raisedByName || "").trim() || user?.name || raisedByEmail;

    let ticket;
    try {
      ticket = await createTicket({
        title,
        description,
        priority: priorityForPlan(planAt),
        category: "General",
        planAt,
        planTime: istTime(planAt),
        cc: b.cc,
        sourceRef,
        shortNoticeReason: b.shortNoticeReason,
        raiser: { id: user ? String(user._id) : "hr-forms", name, email: raisedByEmail, role: user?.role || "user" },
        activityMessage: "Ticket raised automatically (HR-Forms)",
      });
    } catch (err) {
      // Two calls with the same sourceRef at once: the unique index stops
      // the second — hand back the first.
      if (err?.code === 11000 && /source_ref/.test(err.message || "")) {
        const dup = await Ticket.findOne({ source_ref: sourceRef });
        if (dup) return res.json({ success: true, created: false, data: summary(dup) });
      }
      throw err;
    }

    res.status(201).json({ success: true, created: true, data: summary(ticket) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
