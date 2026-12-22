const mongoose = require('mongoose');

// Workflow: employee submits → Manager approves/rejects → Admin books/cancels.
const STATUSES = [
  'Pending Manager Approval',
  'Rejected by Manager',
  'Pending Admin Booking',
  'Booked',
  'Cancelled by Admin',
];

const activitySchema = new mongoose.Schema(
  {
    by_name: { type: String, default: '' },
    by_email: { type: String, default: '' },
    action: { type: String, required: true }, // created, approved, rejected, booked, cancelled, reminder, escalated
    message: { type: String, default: '' },
  },
  { _id: false, timestamps: { createdAt: 'at', updatedAt: false } }
);

const TravelRequestSchema = new mongoose.Schema(
  {
    travel_id: { type: String, unique: true, trim: true },

    // ── Employee ──
    employee: { type: String, required: true, trim: true },
    employeeEmail: { type: String, default: '', lowercase: true, trim: true },
    empid: { type: String, default: '' },
    // Optional: other employees travelling on the same request.
    coTravellers: { type: [String], default: [] },
    designation: { type: String, default: '' },
    category: { type: String, default: '' },
    dept: { type: String, default: '' },
    purpose: { type: String, default: '' },

    // ── Approving manager ──
    manager: { type: String, required: true, trim: true },
    managerEmail: { type: String, default: '', lowercase: true, trim: true },

    // ── Linked event (HR-Forms Outing) ──
    eventId: { type: String, default: '' },
    eventName: { type: String, default: '' },
    eventDate: { type: Date, default: null },
    eventCreatedAt: { type: Date, default: null },

    // ── Journey ──
    journeyType: { type: String, default: 'Planned' },
    unplannedApproved: { type: String, default: '' },
    bookingType: { type: String, enum: ['Normal', 'Tatkal'], default: 'Normal' },
    from: { type: String, default: '' },
    to: { type: String, default: '' },
    outDate: { type: String, default: '' }, // YYYY-MM-DD
    outTime: { type: String, default: '' }, // time slot label
    departureAt: { type: Date, default: null }, // start of the slot, IST
    outMode: { type: String, default: '' },
    // What "Other" means, typed on the form when the mode is Other.
    outModeOther: { type: String, default: '' },
    returnRequired: { type: String, default: 'Yes' },
    returnFrom: { type: String, default: '' },
    returnTo: { type: String, default: '' },
    returnDate: { type: String, default: '' },
    returnTime: { type: String, default: '' },
    returnMode: { type: String, default: '' },
    returnModeOther: { type: String, default: '' },
    railEntitlement: { type: String, default: '' },

    // ── Hotel ──
    hotel: { type: String, default: 'No' },
    hotelAddress: { type: String, default: '' },
    checkin: { type: String, default: '' },
    checkout: { type: String, default: '' },
    nights: { type: Number, default: 0 },
    room: { type: String, default: '' },

    estimate: { type: Number, default: 0 },
    // Petty cash (advance) asked for with this trip: Yes/No, and how much.
    pettyCash: { type: String, enum: ['Yes', 'No'], default: 'No' },
    pettyCashAmount: { type: Number, default: 0 },
    remarks: { type: String, default: '' },

    // ── Workflow ──
    status: { type: String, enum: STATUSES, default: 'Pending Manager Approval', index: true },
    createdBy: { type: String, default: '' },

    managerActionAt: { type: Date, default: null },
    managerActionBy: { type: String, default: '' },
    managerRemarks: { type: String, default: '' },

    // Admin must book within 2 days of manager approval.
    adminDueAt: { type: Date, default: null },
    adminActionAt: { type: Date, default: null },
    adminActionBy: { type: String, default: '' },
    adminActionByEmail: { type: String, default: '' },
    bookingDetails: { type: String, default: '' },
    bookingCost: { type: Number, default: null }, // actual amount spent, entered by Admin
    // Tickets / hotel vouchers uploaded via /api/uploads.
    bookingAttachments: [{ _id: false, name: String, url: String }],
    adminRemarks: { type: String, default: '' },

    // ── Scoring (negative points) ──
    // Linked event: days between the event being created and this request
    // (context for the manager, not scored).
    eventLagDays: { type: Number, default: null },
    // Employee: should request by noticeDeadline, set by the onward mode —
    // Flight/Train/Bus 1 month before departure ("YYYY-MM-DD"), Company Car
    // 24 h / Hired Car 12 h (ISO instant); -1 per day after it. Own Vehicle
    // and Other have no rule ('' and score 0). noticeRule is the rule's text
    // ("24 hours before departure"); '' on requests from before Dec 2026,
    // which were all 1 month. See utils/travel/travelRules.js.
    noticeDeadline: { type: String, default: '' },
    noticeRule: { type: String, default: '' },
    noticeLateDays: { type: Number, default: 0 },
    employeeScore: { type: Number, default: 0 },
    // Admin: days booked past adminDueAt. Always 0 on a short-notice request.
    adminDelayDays: { type: Number, default: 0 },
    adminScore: { type: Number, default: 0 },

    // Submitted after noticeDeadline (less notice than the mode needs). Escalated
    // against the employee on the HR-Forms Escalations dashboard (raised by
    // the Admin); hrEscalatedAt stays null until HR-Forms accepts it, so the
    // hourly cron can retry. The Admin isn't scored on these requests.
    shortNotice: { type: Boolean, default: false },
    hrEscalatedAt: { type: Date, default: null },
    hrEscalationCase: { type: String, default: '' },

    // How many emails this request's thread has had — numbers each mail's top
    // line ("1 · New request", "2 · Approved", …). See travelMails.js.
    mailCount: { type: Number, default: 0 },

    // ── Escalation tracking (each sent once) ──
    managerReminderSentAt: { type: Date, default: null },
    managerEscalatedAt: { type: Date, default: null },
    adminReminderSentAt: { type: Date, default: null },
    adminEscalatedAt: { type: Date, default: null },

    activity: { type: [activitySchema], default: [] },
  },
  { timestamps: true }
);

TravelRequestSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model('TravelRequest', TravelRequestSchema);
