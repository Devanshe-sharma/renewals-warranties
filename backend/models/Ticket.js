const mongoose = require('mongoose');

const activitySchema = new mongoose.Schema(
  {
    author_id: { type: String, required: true },
    author_name: { type: String, required: true },
    action: {
      type: String,
      enum: ['created', 'comment', 'status_change', 'assigned', 'followup'],
      required: true,
    },
    message: { type: String, default: '' },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } }
);

// One entry in a ticket's Status + Remark thread. Anyone in the chain (the
// assignee/admin, the requester, or someone kept in CC) can add one, as many
// times as needed. Only the assignee side can change the status, so `status`
// is '' on entries that are just a remark.
const updateSchema = new mongoose.Schema(
  {
    author_id: { type: String, required: true },
    author_name: { type: String, required: true },
    author_email: { type: String, default: '' },
    author_designation: { type: String, default: '' },
    author_role: { type: String, enum: ['Assignee', 'Requester', 'CC'], required: true },
    status: { type: String, default: '' },
    remark: { type: String, default: '' },
    // Only on the entry that closes the ticket: what was done (required to
    // close) and, when closed after the Action Needed By time, why it was late.
    work_done: { type: String, default: '' },
    delay_reason: { type: String, default: '' },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } }
);

const TicketSchema = new mongoose.Schema(
  {
    ticket_id: { type: String, unique: true, trim: true },

    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },

    attachment_link: { type: String, default: '' },
    attachment_file_url: { type: String, default: '' },
    // Original name of the uploaded file — the link text in ticket emails.
    attachment_file_name: { type: String, default: '' },

    priority: {
      type: String,
      enum: ['Low', 'Medium', 'Critical'],
      default: 'Medium',
    },
    // Stationery tickets can be raised (Critical included) for any time
    // without a short-notice escalation — see ticketRoutes.js.
    category: {
      type: String,
      enum: ['General', 'Stationery'],
      default: 'General',
    },
    status: {
      type: String,
      enum: ['Open', 'In Progress', 'Resolved', 'Closed'],
      default: 'Open',
    },

    raised_by_id: { type: String, required: true },
    raised_by_name: { type: String, required: true },
    raised_by_email: { type: String, default: '' },
    raised_by_role: { type: String, default: 'user' },
    // From the HR-Forms onboarding registry at raise time, for display
    // ("Adesh Kumar Gupta (Production Head)"). '' if HR-Forms had no match.
    raised_by_designation: { type: String, default: '' },

    // Subject of this ticket's email thread, fixed when the ticket is raised
    // so every later mail matches it (Gmail threads only on a matching
    // subject). '' on tickets raised before Dec 2026's "[TKT-0126] …" format:
    // those keep the old "Ticket TKT-0126: …" subject (see sendTicketMail.js).
    mail_subject: { type: String, default: '' },
    // How many emails this ticket's thread has had — numbers each mail's top
    // line ("1 · New ticket", "2 · Update", …). See sendTicketMail.js.
    mail_count: { type: Number, default: 0 },

    // Extra addresses the raiser wants looped in on this ticket's emails.
    cc: { type: [String], default: [] },

    // Every ticket goes to the Admin — there's only one handler, so this
    // isn't a picker, just a fixed label.
    assigned_to_name: { type: String, default: 'Admin' },
    assigned_to_designation: { type: String, default: '' },

    // "Action Needed By" — when the raiser wants the work done. Required on
    // new tickets; the deadline the Status & Score is judged against. Set
    // once on the raise-ticket form; not editable afterward. plan_date holds
    // the full date + time; plan_time keeps the "HH:MM" the raiser picked,
    // so older date-only tickets don't show a made-up time.
    plan_date: { type: Date, default: null },
    plan_time: { type: String, default: '' },

    // Raised with less than 24 hours' notice before the plan date/time.
    // Reported to the HR-Forms Escalations dashboard only — never shown in
    // this app's UI. hr_escalated_at stays null until HR-Forms accepts it,
    // so the hourly cron can retry (see cron/ticketEscalationCron.js).
    short_notice: { type: Boolean, default: false },
    hr_escalated_at: { type: Date, default: null },
    hr_escalation_case: { type: String, default: '' },
    // Why less than 24 hours' notice was given — set by tickets raised by
    // another system (e.g. HR-Forms Joining Kit for a last-minute joining).
    // Shown under the description and sent with the HR escalation.
    short_notice_reason: { type: String, default: '' },

    // Idempotency key for tickets raised via POST /api/external/tickets
    // (e.g. "hr-onboarding:<id>:joining-kit"): the same key never makes a
    // second ticket. Absent on tickets raised in the portal.
    source_ref: { type: String, default: undefined },

    // Set only by the admin via PUT /:id/manage — when it was actually done.
    done_date: { type: Date, default: null },

    // Legacy single remark from before the updates thread existed — kept so
    // older tickets still show it. New remarks go into `updates`.
    remarks: { type: String, default: '' },

    // Status + Remark thread (1-to-many), oldest first.
    updates: { type: [updateSchema], default: [] },

    activity: { type: [activitySchema], default: [] },
  },
  {
    collection: 'tickets',
    timestamps: true,
  }
);

// ── Auto-generate ticket_id ───────────────────────────────
TicketSchema.pre('save', async function (next) {
  if (this.ticket_id) return next();
  try {
    const last = await this.constructor
      .findOne({}, { ticket_id: 1 })
      .sort({ createdAt: -1 })
      .lean();
    let nextNum = 1;
    if (last?.ticket_id) {
      const num = parseInt(last.ticket_id.replace('TKT-', ''), 10);
      if (!isNaN(num)) nextNum = num + 1;
    }
    this.ticket_id = `TKT-${String(nextNum).padStart(4, '0')}`;
    // New tickets get the "[TKT-0126] title · raiser" thread subject.
    if (this.isNew && !this.mail_subject) {
      this.mail_subject = `[${this.ticket_id}] ${this.title} · ${this.raised_by_name}`;
    }
    next();
  } catch (err) {
    next(err);
  }
});

TicketSchema.index({ ticket_id: 1 });
TicketSchema.index({ status: 1 });
TicketSchema.index({ priority: 1 });
TicketSchema.index({ raised_by_id: 1 });
TicketSchema.index({ source_ref: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Ticket', TicketSchema);
