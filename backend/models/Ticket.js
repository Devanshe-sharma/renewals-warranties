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

const TicketSchema = new mongoose.Schema(
  {
    ticket_id: { type: String, unique: true, trim: true },

    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },

    attachment_link: { type: String, default: '' },
    attachment_file_url: { type: String, default: '' },

    priority: {
      type: String,
      enum: ['Low', 'Medium', 'Critical'],
      default: 'Medium',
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

    // Extra addresses the raiser wants looped in on this ticket's emails.
    cc: { type: [String], default: [] },

    // Every ticket goes to the Admin — there's only one handler, so this
    // isn't a picker, just a fixed label.
    assigned_to_name: { type: String, default: 'Admin' },

    // Set once by the raiser on the raise-ticket form; not editable afterward.
    // plan_date holds the full date + time; plan_time keeps the "HH:MM" the
    // raiser picked, so older date-only tickets don't show a made-up time.
    plan_date: { type: Date, default: null },
    plan_time: { type: String, default: '' },

    // Raised with less than 24 hours' notice before the plan date/time.
    // Reported to the HR-Forms Escalations dashboard only — never shown in
    // this app's UI. hr_escalated_at stays null until HR-Forms accepts it,
    // so the hourly cron can retry (see cron/ticketEscalationCron.js).
    short_notice: { type: Boolean, default: false },
    hr_escalated_at: { type: Date, default: null },
    hr_escalation_case: { type: String, default: '' },

    // Set only by the admin via PUT /:id/manage — when it was actually done.
    done_date: { type: Date, default: null },

    // The admin's note left when closing the ticket — shown to the raiser
    // only inside the ticket detail popup, never in the table.
    remarks: { type: String, default: '' },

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
    next();
  } catch (err) {
    next(err);
  }
});

TicketSchema.index({ ticket_id: 1 });
TicketSchema.index({ status: 1 });
TicketSchema.index({ priority: 1 });
TicketSchema.index({ raised_by_id: 1 });

module.exports = mongoose.model('Ticket', TicketSchema);
