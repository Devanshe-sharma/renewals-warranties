import React, { useContext, useEffect, useMemo, useState } from "react";
import { Autocomplete, TextField } from "@mui/material";
import { UserContext } from "../../context/UserContext";
import {
  travelApi, errorMessage, eventLag, noticeScore, fmtDate, fmtDateTime, fmtDue, NOTICE_RULES, noticeRuleLabel,
} from "./travelStore";

const DEPARTMENTS = ["Admin", "Engineering", "Production", "Sales", "HR", "Accounts", "IT", "Management"];
const MODES = ["Flight", "Train", "Bus", "Company Car", "Hired Car", "Own Vehicle", "Other"];
// Category A: every mode, no approval question. Everyone else: planned trips
// can't go by flight; unplanned trips may, but must say whether it's approved.
const isTopManagement = (f) => f.category === "Category A";
const modesFor = (f) =>
  isTopManagement(f) || f.journeyType === "Unplanned" ? MODES : MODES.filter((m) => m !== "Flight");
const needsApproval = (f) => f.journeyType === "Unplanned" && !isTopManagement(f);

// Keep the mode selections and approval answer valid after the category or
// journey type changes (e.g. Flight picked as Category A, then switched to B).
function normalizeTravelRules(f) {
  const allowed = modesFor(f);
  return {
    ...f,
    outMode: allowed.includes(f.outMode) ? f.outMode : "Train",
    returnMode: allowed.includes(f.returnMode) ? f.returnMode : "Train",
    unplannedApproved: needsApproval(f) ? f.unplannedApproved : "",
  };
}
const ROOM_TYPES = ["Single", "Double", "Twin", "Other"];

const TIME_SLOTS = [
  "Early Morning (12 AM – 6 AM)",
  "Morning (6 AM – 12 PM)",
  "Afternoon (12 PM – 4 PM)",
  "Evening (4 PM – 8 PM)",
  "Night (8 PM – 12 AM)",
];

// Travel entitlement categories by designation, with each category's rail
// class entitlement.
const CATEGORIES = [
  {
    value: "Category A",
    label: "Category A – Top Management",
    rail: "AC I Tier / Executive Class",
    designations: ["Managing Director", "CEO", "Director"],
  },
  {
    value: "Category B",
    label: "Category B – Senior Management / Department Heads",
    rail: "AC II Tier",
    designations: ["Department Head", "Functional Head", "Manager", "Deputy Manager"],
  },
  {
    value: "Category C",
    label: "Category C – Executives & Operational Staff",
    rail: "AC III Tier / Chair Car",
    designations: ["Executive", "Assistant Manager", "Officer", "Engineer", "Coordinator", "Technician", "Trainee", "Operator", "Supervisor"],
  },
];
const railEntitlement = (category) => CATEGORIES.find((c) => c.value === category)?.rail || "";

// Best guess at the category from an HR designation such as "Senior
// Executive - Sales". More specific titles are checked first so "Assistant
// Manager" lands in C and "Managing Director" in A, not B via "Manager".
function categoryForDesignation(designation) {
  const d = String(designation || "").toLowerCase();
  if (!d) return "";
  if (d.includes("assistant manager")) return "Category C";
  if (d.includes("managing director") || /\bceo\b/.test(d) || d.includes("director")) return "Category A";
  if (d.includes("head") || d.includes("manager")) return "Category B";
  const c = CATEGORIES[2].designations.some((x) => d.includes(x.toLowerCase()));
  return c ? "Category C" : "";
}

const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const blankForm = () => ({
  requestDate: todayISO(),
  employee: "",
  employeeEmail: "",
  coTravellers: [], // optional: other employees travelling on this request
  empid: "",
  designation: "",
  category: "",
  dept: "Admin",
  manager: "",
  managerEmail: "",
  purpose: "",
  eventId: "",
  from: "",
  to: "",
  journeyType: "Planned",
  unplannedApproved: "",
  bookingType: "Normal",
  outDate: "",
  outTime: "",
  outMode: "Train",
  outModeOther: "",
  returnRequired: "Yes",
  returnFrom: "",
  returnTo: "",
  returnDate: "",
  returnTime: "",
  returnMode: "Train",
  returnModeOther: "",
  hotel: "Yes",
  hotelAddress: "",
  checkin: "",
  checkout: "",
  nights: "",
  room: "Single",
  estimate: "",
  pettyCash: "No",
  pettyCashAmount: "",
  remarks: "",
});

// Form fields filled in from an HR-Forms employee record. Origin defaults to
// their office location but only if the user hasn't typed one already.
// The manager is looked up by name in the same list so the approval email
// has an address to go to.
const employeeFields = (emp, form, employees = []) => {
  const mgr = employees.find((e) => e.name.toLowerCase() === (emp.reportingHead || "").toLowerCase());
  return {
    employee: emp.name,
    employeeEmail: emp.email,
    empid: emp.empId || "",
    designation: emp.designation || "",
    category: categoryForDesignation(emp.designation) || form.category,
    dept: emp.dept || "Admin",
    manager: emp.reportingHead || "",
    managerEmail: mgr?.email || "",
    from: form.from || emp.location || "",
  };
};

// Notice hint under the Onward Mode picker.
const modeNoticeHint = (mode) => {
  const rule = NOTICE_RULES[mode];
  return rule
    ? `${mode}: request at least ${noticeRuleLabel(rule)}. Less notice is scored −1 per day late and escalated.`
    : `${mode}: no notice rule — no late score or escalation.`;
};

// Brisk Olive norm: classes from bo/bo.css (bo-input, bo-field, bo-sec, …).
const muiInput = { "& .MuiOutlinedInput-root": { borderRadius: "6px", fontSize: 14, background: "var(--surface)" } };
const hint = { fontSize: 12, color: "var(--ink-muted)" };
const section = { borderTop: "1px solid var(--divider)", margin: "24px 0 0", paddingTop: 20 };

// "Departure Date *" → label with a red asterisk.
function Field({ label, full, children }) {
  const required = label.endsWith(" *");
  return (
    <div className="bo-field" style={{ minWidth: 0, ...(full ? { gridColumn: "1 / -1" } : null) }}>
      <label>{required ? label.slice(0, -2) : label}{required && <span className="req">*</span>}</label>
      {children}
    </div>
  );
}

export default function TravelRequestForm({ onSave, onCancel }) {
  const { user, token } = useContext(UserContext);
  const [form, setForm] = useState(blankForm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [employees, setEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [employeesError, setEmployeesError] = useState("");

  const [events, setEvents] = useState([]);
  const [eventsError, setEventsError] = useState("");

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Picking an employee fills in everything HR-Forms knows about them; the
  // fields stay editable since some HR records have no ID / reporting head.
  const pickEmployee = (emp) =>
    setForm((f) =>
      normalizeTravelRules({
        ...f,
        ...(emp
          ? employeeFields(emp, f, employees)
          : { employee: "", employeeEmail: "", empid: "", designation: "", category: "", manager: "", managerEmail: "" }),
      })
    );

  const pickManager = (emp) =>
    setForm((f) => ({ ...f, manager: emp?.name || "", managerEmail: emp?.email || "" }));

  // Category and journey type decide which modes are allowed and whether the
  // approval question is asked, so re-check those whenever either changes.
  const setRuleField = (k) => (e) => {
    const value = e.target.value;
    setForm((f) => normalizeTravelRules({ ...f, [k]: value }));
  };

  useEffect(() => {
    let cancelled = false;
    travelApi(token, "/employees").then((r) => {
      if (cancelled) return;
      setLoadingEmployees(false);
      if (!r.ok) {
        setEmployeesError(errorMessage(r, "Could not load employee list"));
        return;
      }
      const list = r.data.data;
      setEmployees(list);
      // Default to the logged-in user, like most requests will be.
      const me = list.find((e) => e.email === (user?.email || "").toLowerCase());
      if (me) setForm((f) => (f.employee ? f : normalizeTravelRules({ ...f, ...employeeFields(me, f, list) })));
    });
    travelApi(token, "/events").then((r) => {
      if (cancelled) return;
      if (r.ok) setEvents(r.data.data);
      else setEventsError(errorMessage(r, "Could not load events"));
    });
    return () => { cancelled = true; };
  }, [token, user?.email]);

  // Department options follow HR-Forms's department names; fall back to the
  // fixed list if the employee list couldn't be loaded.
  const departments = useMemo(() => {
    const list = employees.length
      ? [...new Set(employees.map((e) => e.dept).filter(Boolean))].sort()
      : DEPARTMENTS;
    return form.dept && !list.includes(form.dept) ? [form.dept, ...list] : list;
  }, [employees, form.dept]);

  const selectedEmployee = employees.find((e) => e.empId === form.empid && e.name === form.employee) || null;
  const selectedManager = employees.find((e) => e.email && e.email === form.managerEmail) || null;
  const selectedEvent = events.find((e) => e.id === form.eventId) || null;
  const lag = selectedEvent ? eventLag(selectedEvent.createdAt) : null;
  const notice = noticeScore(form.outDate, form.outTime, form.outMode);

  const input = (k, type = "text", extra = {}) => (
    <input className="bo-input" type={type} value={form[k]} onChange={set(k)} {...extra} />
  );
  // options: strings, or { value, label }; placeholder adds an empty first option.
  const select = (k, options, { onChange, placeholder } = {}) => (
    <select className="bo-input" value={form[k]} onChange={onChange || set(k)}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const value = typeof o === "string" ? o : o.value;
        return <option key={value} value={value}>{typeof o === "string" ? o : o.label}</option>;
      })}
    </select>
  );

  const returnOn = form.returnRequired === "Yes";
  const hotelOn = form.hotel === "Yes";
  const modes = modesFor(form);
  const askApproval = needsApproval(form);
  const rail = railEntitlement(form.category);
  const byTrain = form.outMode === "Train" || (returnOn && form.returnMode === "Train");

  const railNote = (
    <div className="bo-callout info">
      <b>Rail Entitlement</b>
      <div>{rail ? `${rail} (${form.category})` : "Select a category under Employee & Purpose."}</div>
    </div>
  );

  // Searchable HR-Forms employee dropdown, used for the employee and the manager.
  const employeePicker = (value, onPick, placeholder) => (
    <Autocomplete
      size="small"
      autoHighlight
      options={employees}
      loading={loadingEmployees}
      value={value}
      onChange={(_, emp) => onPick(emp)}
      getOptionLabel={(e) => e.name}
      isOptionEqualToValue={(a, b) => a.empId === b.empId}
      renderOption={(props, e) => (
        <li {...props} key={e.empId}>
          <div>
            <div style={{ fontSize: 14 }}>{e.name}</div>
            <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {[e.empId, e.designation, e.dept].filter(Boolean).join(" · ")}
            </div>
          </div>
        </li>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={loadingEmployees ? "Loading employees…" : placeholder}
          sx={muiInput}
        />
      )}
    />
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const required = [
      ["employee", "Employee Name"],
      ["category", "Category"],
      ["manager", "Approving Manager"],
      ["purpose", "Business Purpose"],
      ["from", "Origin"],
      ["to", "Destination"],
      ["outDate", "Departure Date"],
      ["estimate", "Estimated Total Travel Cost"],
    ];
    if (askApproval) required.push(["unplannedApproved", "Is this approved?"]);
    if (form.outMode === "Other") required.push(["outModeOther", "Onward Mode (Other)"]);
    if (returnOn && form.returnMode === "Other") required.push(["returnModeOther", "Return Mode (Other)"]);
    if (form.pettyCash === "Yes") required.push(["pettyCashAmount", "Petty Cash Amount"]);
    const missing = required.filter(([k]) => !String(form[k]).trim()).map(([, l]) => l);
    if (missing.length) {
      setError(`Please fill in: ${missing.join(", ")}`);
      return;
    }
    if (returnOn && form.returnDate && form.returnDate < form.outDate) {
      setError("Return date cannot be earlier than the onward date.");
      return;
    }
    if (hotelOn && form.checkin && form.checkout && form.checkout < form.checkin) {
      setError("Check-out date cannot be earlier than check-in.");
      return;
    }

    // Short notice is allowed (scored + escalated); only a past day is not.
    if (form.outDate < todayISO()) {
      setError("The departure date cannot be in the past.");
      return;
    }

    setSaving(true);
    const r = await travelApi(token, "/requests", {
      method: "POST",
      body: {
        ...form,
        railEntitlement: byTrain ? rail : "",
        returnFrom: returnOn ? form.returnFrom || form.to : "",
        returnTo: returnOn ? form.returnTo || form.from : "",
      },
    });
    setSaving(false);
    if (!r.ok) {
      setError(errorMessage(r, "Could not submit the request"));
      return;
    }

    setForm(blankForm());
    onSave && onSave(r.data.data);
  };

  return (
    <>
      <div className="bo-rec-head">
        <div style={{ minWidth: 0, flex: "1 1 360px" }}>
          <h2 className="bo-rec-name">New Travel Request</h2>
        </div>
        <div className="bo-stats" style={{ gridTemplateColumns: "170px" }}>
          <div className="bo-stat" style={{ borderRight: 0 }}><span><b>{fmtDate(form.requestDate)}</b>Request Date</span></div>
        </div>
      </div>

      <form onSubmit={handleSubmit} onReset={(e) => { e.preventDefault(); setForm(blankForm()); setError(""); }}>
          <h3 className="bo-sec">Employee &amp; Purpose</h3>
          <div className="rw-grid-3">
            <Field label="Employee Name *">
              {employeesError
                ? input("employee", "text", { placeholder: "Type employee name" })
                : employeePicker(selectedEmployee, pickEmployee, "Search employee")}
              {employeesError && (
                <span className="bo-err" style={{ fontSize: 12 }}>
                  {employeesError} — type the name instead.
                </span>
              )}
            </Field>
            <Field label="Other Employees Travelling">
              <Autocomplete
                multiple
                freeSolo
                autoHighlight
                size="small"
                options={employees.map((e) => e.name).filter((n) => n !== form.employee)}
                loading={loadingEmployees}
                value={form.coTravellers}
                onChange={(_, names) =>
                  setForm((f) => ({ ...f, coTravellers: [...new Set(names.map((n) => String(n).trim()).filter(Boolean))] }))
                }
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder={form.coTravellers.length ? "" : "Search or type names, press Enter"}
                    sx={muiInput}
                  />
                )}
              />
            </Field>
            <Field label="Employee ID">{input("empid", "text", { placeholder: "Auto-filled from employee" })}</Field>
            <Field label="Designation">{input("designation", "text", { placeholder: "Auto-filled from employee" })}</Field>
            <Field label="Category *">
              {select("category", CATEGORIES, { placeholder: "Select category", onChange: setRuleField("category") })}
              {form.category && (
                <span style={hint}>
                  {CATEGORIES.find((c) => c.value === form.category).designations.join(", ")}
                </span>
              )}
            </Field>
            <Field label="Department *">{select("dept", departments)}</Field>
            <Field label="Approving Manager *">
              {employeesError
                ? input("manager", "text", { placeholder: "Type manager name" })
                : employeePicker(selectedManager, pickManager, form.manager || "Auto-filled from reporting head")}
              {!employeesError && form.manager && !form.managerEmail && (
                <span style={{ ...hint, color: "var(--warning)" }}>
                  “{form.manager}” isn't in the employee list — pick the manager so the approval email reaches them.
                </span>
              )}
            </Field>
            <Field label="Related Event (HR-Forms Outing)" full>
              <select className="bo-input" value={form.eventId} onChange={set("eventId")}>
                <option value="">Not linked to an event</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                    {ev.date ? ` — ${fmtDate(ev.date)}` : ""}
                    {ev.place ? ` · ${ev.place}` : ""}
                  </option>
                ))}
              </select>
              {eventsError && <span className="bo-err" style={{ fontSize: 12 }}>{eventsError}</span>}
              {selectedEvent && lag && (
                <div className="bo-callout info" style={{ marginTop: 8 }}>
                  <b>Event Timing</b>
                  <div>Event created on <b>{fmtDateTime(selectedEvent.createdAt)}</b> · travel request raised{" "}
                  <b style={{ display: "inline", color: "inherit" }}>{lag.days === 0 ? "the same day" : `${lag.days} day${lag.days === 1 ? "" : "s"} later`}</b>.</div>
                </div>
              )}
            </Field>
            <Field label="Business Purpose *" full>
              <textarea
                className="bo-input" rows={3}
                value={form.purpose}
                onChange={set("purpose")}
                placeholder="Client meeting, factory visit, training…"
              />
            </Field>
          </div>

          <h3 className="bo-sec" style={section}>Onward Journey</h3>
          <div className="rw-grid-3">
            <Field label="Planned or Unplanned? *">
              {select("journeyType", ["Planned", "Unplanned"], { onChange: setRuleField("journeyType") })}
              <span style={hint}>
                {isTopManagement(form)
                  ? "Category A: all travel modes available, no approval needed."
                  : form.journeyType === "Planned"
                    ? "Flight is not available for planned travel."
                    : "Unplanned travel needs approval."}
              </span>
            </Field>
            {askApproval && (
              <Field label="Is This Approved? *">{select("unplannedApproved", ["Yes", "No"], { placeholder: "Select" })}</Field>
            )}
            <Field label="Origin *">{input("from")}</Field>
            <Field label="Destination *">{input("to")}</Field>
            <Field label="Booking Type *">{select("bookingType", ["Normal", "Tatkal"])}</Field>
            <Field label="Departure Date *">{input("outDate", "date", { min: todayISO() })}</Field>
            <Field label="Departure Time Slot">{select("outTime", TIME_SLOTS, { placeholder: "Select time slot" })}</Field>
            <Field label="Onward Mode">
              {select("outMode", modes)}
              <span style={hint}>{modeNoticeHint(form.outMode)}</span>
            </Field>
            {form.outMode === "Other" && (
              <Field label="Onward Mode (Other) *">{input("outModeOther", "text", { placeholder: "e.g. Auto rickshaw, ferry", maxLength: 100 })}</Field>
            )}
          </div>
          {notice && (
            <div className={`bo-callout ${notice.late > 0 ? "danger" : "success"}`}>
              <b>{notice.late > 0 ? `${notice.late} day${notice.late === 1 ? "" : "s"} late` : "On time"}</b>
              <div>
                Travel should be requested by {fmtDue(notice.deadline)} ({notice.label}).{" "}
                {notice.late > 0
                  ? `Late score −${notice.late}, and it will be escalated. Your manager will see this.`
                  : "No late score."}
              </div>
            </div>
          )}
          {form.outMode === "Train" && railNote}

          <h3 className="bo-sec" style={section}>Return Journey</h3>
          <div className="rw-grid-3">
            <Field label="Return Journey Required?">{select("returnRequired", ["Yes", "No"])}</Field>
            {returnOn && (
              <>
                <Field label="Return From">{input("returnFrom", "text", { placeholder: form.to || "Defaults to destination" })}</Field>
                <Field label="Return To">{input("returnTo", "text", { placeholder: form.from || "Defaults to origin" })}</Field>
                <Field label="Return Date">{input("returnDate", "date", { min: form.outDate || undefined })}</Field>
                <Field label="Return Time Slot">{select("returnTime", TIME_SLOTS, { placeholder: "Select time slot" })}</Field>
                <Field label="Return Mode">{select("returnMode", modes)}</Field>
                {form.returnMode === "Other" && (
                  <Field label="Return Mode (Other) *">{input("returnModeOther", "text", { placeholder: "e.g. Auto rickshaw, ferry", maxLength: 100 })}</Field>
                )}
              </>
            )}
          </div>
          {returnOn && form.returnMode === "Train" && railNote}

          <h3 className="bo-sec" style={section}>Hotel</h3>
          <div className="rw-grid-3">
            <Field label="Hotel Required?">{select("hotel", ["Yes", "No"])}</Field>
            {hotelOn && (
              <>
                <Field label="Hotel City / Preferred Area">{input("hotelAddress")}</Field>
                <Field label="Check-In Date">{input("checkin", "date")}</Field>
                <Field label="Check-Out Date">{input("checkout", "date", { min: form.checkin || undefined })}</Field>
                <Field label="Number of Nights">{input("nights", "number", { min: 0 })}</Field>
                <Field label="Room Type">{select("room", ROOM_TYPES)}</Field>
              </>
            )}
          </div>

          <h3 className="bo-sec" style={section}>Cost &amp; Remarks</h3>
          <div className="rw-grid-3">
            <Field label="Estimated Total Travel Cost (₹) *">{input("estimate", "number", { min: 0, step: 1 })}</Field>
            <Field label="Petty Cash Required?">{select("pettyCash", ["Yes", "No"])}</Field>
            {form.pettyCash === "Yes" && (
              <Field label="Petty Cash Amount (₹) *">{input("pettyCashAmount", "number", { min: 1, step: 1 })}</Field>
            )}
            <Field label="Special Requirements" full>
              <textarea
                className="bo-input" rows={3}
                value={form.remarks}
                onChange={set("remarks")}
                placeholder="Preferred flight time, hotel category, advance request…"
              />
            </Field>
          </div>

          {error && <div className="bo-callout danger"><b>Can't Submit Yet</b><div>{error}</div></div>}

          <div className="bo-form-actions" style={{ marginTop: 24 }}>
            <button type="submit" className="bo-primary" disabled={saving}>
              {saving ? "Submitting…" : "Submit for Approval"}
            </button>
            <button type="reset" className="bo-secondary">Clear Form</button>
            {onCancel && <button type="button" className="bo-secondary" onClick={onCancel}>Cancel</button>}
          </div>
        </form>
    </>
  );
}
