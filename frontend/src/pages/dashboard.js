import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import NewForm from "./newform";
import UpdateForm from "./updateform";
import { UserContext } from "../context/UserContext";
import { EmployeePicker, EmployeeMultiPicker, findEmployee, DEFAULT_CC, withFixedCc } from "../components/EmployeePicker";
import TopBar from "../bo/TopBar";
import Icon from "../bo/icons";
import {
  Pill, DateCell, filterRows, includesText, sortRows, useListState, ListPanel, ListTable, ActionMenu,
  RecordPanel, downloadCsv,
} from "../bo/ListKit";
import { normInput, normSelect, normReadOnly, FormSection, FormField, ReminderPreview } from "../bo/formKit";
import "../bo/bo.css";

const API = process.env.REACT_APP_API_URL;

const FREQ_MONTHS = { Monthly: 1, Quarterly: 3, "Half Yearly": 6, Annually: 12 };
const DEFAULT_REMIND = {
  Annually:      { r1: 30, r2: 10, rf: 1 },
  "Half Yearly": { r1: 30, r2: 10, rf: 1 },
  Quarterly:     { r1: 10, r2:  5, rf: 1 },
  Monthly:       { r1: 10, r2:  5, rf: 1 },
};

const FREQ_COUNT_OPTIONS = {
  Monthly:       Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1} Month${i > 0 ? "s" : ""}`,      value: i + 1 })),
  Quarterly:     Array.from({ length: 4  }, (_, i) => ({ label: `${i + 1} Quarter${i > 0 ? "s" : ""}`,    value: (i + 1) * 3 })),
  "Half Yearly": Array.from({ length: 4  }, (_, i) => ({ label: `${i + 1} Half Year${i > 0 ? "s" : ""}`,  value: (i + 1) * 6 })),
  Annually:      Array.from({ length: 5  }, (_, i) => ({ label: `${i + 1} Year${i > 0 ? "s" : ""}`,       value: (i + 1) * 12 })),
};

// ── Formats: 13 Nov 2026 · 07:00 · ₹2,63,663 · real minus ──────────────────
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return isNaN(x) ? "" : `${String(x.getDate()).padStart(2, "0")} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};
const fmtTime = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
};
const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : "");
const money = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const minus = (n) => (n < 0 ? `−${Math.abs(n)}` : String(n ?? 0));
const fmtISO      = (d) => d ? new Date(d).toISOString().split("T")[0] : "";
const addDays     = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const addMonths   = (d, n) => { const r = new Date(d); r.setMonth(r.getMonth() + n); return r; };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const toDay       = (d) => { const x = new Date(d); x.setHours(0,0,0,0); return x; };

// ────────────────────────────────────────────────────────
// computeStatus
// ────────────────────────────────────────────────────────
export function computeStatus(renewal, latestEvent = null) {
  const today = toDay(new Date());

  // ── If latest event exists and renewal_required = Yes ──
  // The item was renewed — now check if the NEW expiry is approaching
  if (latestEvent && latestEvent.renewal_required === "Yes") {
    // Use new_expiry_date from the latest event as the new end date
    const newExpiry = latestEvent.new_expiry_date
      ? toDay(new Date(latestEvent.new_expiry_date))
      : null;
    const newR2 = latestEvent.new_expiry_date
      ? toDay(new Date(new Date(latestEvent.new_expiry_date).setDate(
          new Date(latestEvent.new_expiry_date).getDate() - (renewal.reminder2Days || 10)
        )))
      : null;

    if (!newExpiry) return "not_yet_due";
    if (today > newExpiry)              return "overdue";
    if (newR2 && today >= newR2)        return "due";
    return "not_yet_due";
  }

  // ── If latest event is "No" (closed/discontinued) ──
  if (latestEvent && latestEvent.renewal_required === "No") {
    return "overdue";
  }

  // ── No event yet — use original renewal dates ──────────
  const endDate = renewal.endDate   ? toDay(new Date(renewal.endDate))        : null;
  const r2Date  = renewal.reminder2Date ? toDay(new Date(renewal.reminder2Date)) : null;

  if (!endDate)                        return "not_yet_due";
  if (today > endDate)                 return "overdue";
  if (r2Date && today >= r2Date)       return "due";
  return "not_yet_due";
}

// computeItemScore — returns a number (0 or negative)
export function computeItemScore(renewal, latestEvent, allEvents = []) {
  const today = toDay(new Date());

  // ── done_delayed: renewed but after the deadline ──
  // Find the most recent "Yes" event and check if it was late
  if (latestEvent && latestEvent.renewal_required === "Yes") {
    const prevExpiry  = latestEvent.prev_expiry_date ? toDay(new Date(latestEvent.prev_expiry_date)) : null;
    const renewedOn   = latestEvent.new_renewal_date ? toDay(new Date(latestEvent.new_renewal_date)) : null;

    if (prevExpiry && renewedOn && renewedOn > prevExpiry) {
      // done_delayed: negative days from deadline to done
      return -daysBetween(prevExpiry, renewedOn);
    }
    // done on time: 0
    return 0;
  }

  // ── currently overdue: live ticking ──
  const status = computeStatus(renewal, latestEvent);
  if (status === "overdue") {
    const endDate = renewal.endDate ? toDay(new Date(renewal.endDate)) : null;
    if (!endDate) return 0;
    return -daysBetween(endDate, today);
  }

  // not_yet_due or due: 0
  return 0;
}

// computeRenewerScore — sum of all item scores for a renewer
export function computeRenewerScore(renewerName, renewals, latestEventMap) {
  return renewals
    .filter(r => r.renewerName === renewerName || r.responsible === renewerName)
    .reduce((sum, r) => sum + computeItemScore(r, latestEventMap[r.id] ?? null), 0);
}

export function getStatus() { return "not_yet_due"; }

// Status pill, in the norm's words (kept as an export for other pages).
export function StatusBadge({ status }) {
  const word = { overdue: "Overdue", due: "Due", not_yet_due: "Not Yet Due" }[status] || "Not Yet Due";
  const tone = { overdue: "danger", due: "info" }[status] || "";
  return <span className={`bo-pill ${tone}`}>{word}</span>;
}

// ── Map DB renewal → frontend ─────────────────────────────
const mapRenewal = (r) => ({
  id:                 r.item_id                                   || "",
  itemName:           r.item_name                                 || "",
  category:           r.category                                  || "",
  subcategory:        r.subcategory                               || "",
  description:        r.description                               || "",
  vendor:             r.vendor                                    || "",
  authority:          r.authority                                 || "",

  // Renewer
  renewerName:        r.renewer_name       || r.emp_name          || "",
  renewerDepartment:  r.renewer_department || r.department        || "",
  renewerEmail:       r.renewer_email      || r.email             || "",
  responsible:        r.renewer_name       || r.emp_name          || "",
  selectedRenewerId:  r.selected_renewer_id                       || "",

  // Employee / User
  empName:            r.emp_name                                  || "",
  empId:              r.emp_id                                    || "",
  department:         r.department                                || "",
  designation:        r.designation                               || "",
  email:              r.email                                     || "",
  reportingManager:   r.reporting_manager                         || "",
  selectedEmployeeId: r.selected_employee_id                      || "",

  // Dates
  startDate:          r.start_date     ? r.start_date.split("T")[0]     : "",
  endDate:            r.end_date       ? r.end_date.split("T")[0]       : "",
  reminder2Date:      r.reminder2_date ? r.reminder2_date.split("T")[0] : "",

  // Frequency & reminders
  frequency:          r.frequency                                 || "",
  frequencyCount:     r.frequency_count                           ?? 1,
  reminder1Days:      r.reminder1_days                            ?? 30,
  reminder2Days:      r.reminder2_days                            ?? 10,
  reminderFinalDays:  r.reminder_final_days                       ?? 1,

  // Misc
  lastRenewedAt:      r.last_renewed_at                           || null,
  remarks:            r.remarks                                   || "",
  link:               r.link                                      || "",

  // Warranty user
  userPerson:         r.user_person                               || "",
  userDepartment:     r.user_department                           || "",

  // Attachments
  attachment1Link:    r.attachment1_link                          || "",
  attachment2Link:    r.attachment2_link                          || "",

  // Financials
  cost:               r.cost                                      ?? 0,
  currency:           r.currency                                  || "INR",

  // Status / archive
  active:             r.active                                    ?? true,
  isClosed:           r.is_closed                                 ?? false,
  closedAt:           r.closed_at                                 || null,
  pastRenewals:       r.past_renewals                             || [],
  createdAt:          r.createdAt                                 || null,

  // Credentials & service
  serviceLink:        r.service_link                              || "",
  credentialUsername: r.credential_username                       || "",
  credentialPassword: r.credential_password                       || "",

  // CC & recipients
  ccRecipients:       Array.isArray(r.cc_recipients) ? r.cc_recipients : [],
});

function buildLatestEventMap(events) {
  const map = {};
  for (const ev of events) {
    if (!map[ev.item_id]) map[ev.item_id] = ev;
  }
  return map;
}

// Edit an item: the body of /?item=ID&edit=1.
function EditForm({ renewal, categories: categoriesProp, onClose, onSaved }) {
  const [employees,    setEmployees]    = useState([]);
  const [categories,  setCategories]  = useState(categoriesProp || []);
  const [saving,       setSaving]       = useState(false);
  const [errors,       setErrors]       = useState({});
  const [words,        setWords]        = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [saveError,    setSaveError]    = useState("");
 
  const [form, setForm] = useState({
    // Item
    itemName:           renewal.itemName           || "",
    category:           renewal.category           || "",
    subcategory:        renewal.subcategory        || "",
    description:        renewal.description        || "",
    vendor:             renewal.vendor             || "",
    authority:          renewal.authority          || "",
    serviceLink:        renewal.serviceLink        || "",
    credentialUsername: renewal.credentialUsername || "",
    credentialPassword: renewal.credentialPassword || "",
    attachment1Link:    renewal.attachment1Link    || "",
    attachment2Link:    renewal.attachment2Link    || "",
    // Renewer
    selectedRenewerId:  renewal.selectedRenewerId  || "",
    renewerName:        renewal.renewerName        || "",
    renewerDepartment:  renewal.renewerDepartment  || "",
    renewerEmail:       renewal.renewerEmail       || "",
    // User
    selectedEmployeeId: renewal.selectedEmployeeId || "",
    empName:            renewal.empName            || "",
    empId:              renewal.empId              || "",
    department:         renewal.department         || "",
    designation:        renewal.designation        || "",
    email:              renewal.email              || "",
    reportingManager:   renewal.reportingManager   || "",
    ccRecipients:       withFixedCc(renewal.ccRecipients || []), // DA Automation always first
    userPerson:         renewal.userPerson         || "",
    userDepartment:     renewal.userDepartment     || "",
    // Reminders
    startDate:          renewal.startDate          || "",
    frequency:          renewal.frequency          || "",
    frequencyCount:     renewal.frequencyCount     || 1,
    customEndDate:      renewal.endDate            || "",
    reminder1Days:      renewal.reminder1Days      ?? 30,
    reminder2Days:      renewal.reminder2Days      ?? 10,
    reminderFinalDays:  renewal.reminderFinalDays  ?? 1,
    // Misc
    remarks:            renewal.remarks            || "",
    link:               renewal.link               || "",
  });
 
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
 
  // ── fetch employees ──────────────────────────────────────────────────────
  useEffect(() => {
  fetch(`${API}/api/employee`)
    .then(r => r.json())
    // HR-Forms directory, alphabetical (see backend/routes/employeeRoutes.js).
    .then(data => setEmployees(Array.isArray(data) ? data : []))
    .catch(console.error);

  // fetch categories independently
  fetch(`${API}/api/categories`)        // ← your actual endpoint
    .then(r => r.json())
    .then(data => {
      if (Array.isArray(data)) setCategories(data);
      else if (data.success && Array.isArray(data.data)) setCategories(data.data);
    })
    .catch(console.error);
}, []);
 
  // ── word count ───────────────────────────────────────────────────────────
  useEffect(() => {
    setWords((form.description || "").trim().split(/\s+/).filter(Boolean).length);
  }, [form.description]);
 
  // ── default reminder days on frequency change ────────────────────────────
  // AFTER — use a ref to skip the first run
const isFirstRender = useRef(true);
useEffect(() => {
  if (isFirstRender.current) { isFirstRender.current = false; return; }
  if (form.frequency && DEFAULT_REMIND[form.frequency]) {
    const d = DEFAULT_REMIND[form.frequency];
    setForm(f => ({ ...f, reminder1Days: d.r1, reminder2Days: d.r2, reminderFinalDays: d.rf, frequencyCount: 1 }));
  }
}, [form.frequency]); // eslint-disable-line
 
  // ── derived: category → subcategories ───────────────────────────────────
  const selectedCategory = categories.find(c => c.name === form.category);
  const subcats = selectedCategory?.subcategories || [];
 
  // ── derived: end date ────────────────────────────────────────────────────
  const endDate = (() => {
    if (form.frequency === "Other") return form.customEndDate || "";
    if (!form.startDate || !form.frequency) return "";
    const months = ["Monthly", "Annually"].includes(form.frequency)
      ? (form.frequencyCount || 1)
      : (FREQ_MONTHS[form.frequency] || 12);
    return fmtISO(addMonths(new Date(form.startDate), months));
  })();
 
  const rDate = (days) => endDate ? fmtISO(addDays(new Date(endDate), -days)) : "";
 
  // ── employee select handlers ─────────────────────────────────────────────
  const handleRenewerSelect = (emp) => {
    if (!emp) {
      setForm(f => ({ ...f, selectedRenewerId: "", renewerName: "", renewerDepartment: "", renewerEmail: "" }));
      return;
    }
    setForm(f => ({
      ...f,
      selectedRenewerId:  emp._id,
      renewerName:        emp.Emp_name                                     || "",
      renewerDepartment:  emp.Department                                    || "",
      renewerEmail:       emp["desig Email Id"] || emp["Dept Group Email"]  || "",
    }));
  };
 
  const handleEmployeeSelect = (emp) => {
    if (!emp) {
      setForm(f => ({ ...f, selectedEmployeeId: "", empName: "", empId: "", department: "", designation: "", email: "", reportingManager: "" }));
      return;
    }
    setForm(f => ({
      ...f,
      selectedEmployeeId: emp._id,
      empName:            emp.Emp_name            || "",
      empId:              String(emp.Emp_id ?? ""),
      department:         emp.Department           || "",
      designation:        emp.Designation          || "",
      email:              emp["desig Email Id"]    || "",
      reportingManager:   emp["Reporting Manager"] || "",
    }));
  };
 
  // ── the saved people, found in the (alphabetical) HR-Forms list ─────────
  const selectedRenewer  = findEmployee(employees, { id: form.selectedRenewerId,  email: form.renewerEmail, name: form.renewerName });
  const selectedEmployee = findEmployee(employees, { id: form.selectedEmployeeId, email: form.email,        name: form.empName });
  const selectedUser     = findEmployee(employees, { name: form.userPerson });
 
  // ── validation ───────────────────────────────────────────────────────────
  const validate = () => {
    const e = {};
    if (!form.itemName?.trim()) e.itemName     = "Required";
    if (!form.category)         e.category     = "Required";
    if (!form.startDate)        e.startDate    = "Required";
    if (!form.frequency)        e.frequency    = "Required";
    if (form.frequency === "Other" && !form.customEndDate) e.customEndDate = "Required";
    if (words > 150)            e.description  = "Max 150 words";
    setErrors(e);
    return Object.keys(e).length === 0;
  };
 
  const handleSave = async () => {
    if (!validate()) { setSaveError("Fill in the fields marked in red."); return; }
    setSaveError("");
    setSaving(true);
    try {
      const res  = await fetch(`${API}/api/renewals/${renewal.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, endDate }),
      });
      const data = await res.json();
      if (data.success) onSaved();
      else setSaveError(data.message || "Could not save the item");
    } catch (err) {
      setSaveError("Could not save. Check your connection.");
      console.error(err);
    } finally {
      setSaving(false);
    }
  };
 
  // ── style helpers ────────────────────────────────────────────────────────
  const inp = (name, extra = {}) => normInput(!!errors[name], extra);
  const sel = (name) => normSelect(!!errors[name]);
  const ro = (extra = {}) => normReadOnly(extra);
 
  // Form grids use the responsive rw-grid-2 / rw-grid-3 classes (collapse on phones).
 
  return (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
 
          {/* ══════════════════════════════════════════════════════════════
              SECTION 1 — Item Details
          ══════════════════════════════════════════════════════════════ */}
          <ESection title="Item Details">
 
            {/* Row: Item ID + Category */}
            <div className="rw-grid-2">
              <EField label="Item ID">
                <input value={renewal.id} readOnly style={ro()} />
              </EField>
              <EField label="Category *" error={errors.category}>
              <select
                value={form.category}
                onChange={e => { set("category", e.target.value); set("subcategory", ""); }}
                style={sel("category")}
              >
                <option value="">Choose category</option>
                {categories.length === 0 && form.category && (
                  <option value={form.category}>{form.category} (loading…)</option>
                )}
                {form.category && categories.length > 0 && !categories.find(c => c.name === form.category) && (
                  <option value={form.category}>{form.category}</option>
                )}
                {categories.map(c => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </EField>
            </div>
 
            {/* Subcategory — always rendered, options come from selected category */}
            <div style={{ marginTop: 14 }}>
              <EField label="Subcategory">
                <select
                  value={form.subcategory}
                  onChange={e => set("subcategory", e.target.value)}
                  style={sel("")}
                >
                  <option value="">None</option>
                  {form.subcategory && !subcats.find(s => s.name === form.subcategory) && (
                    <option value={form.subcategory}>{form.subcategory}</option>
                  )}
                  {subcats.map(s => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
              </EField>
            </div>
 
            {/* Row: Item Name + Vendor + Authority + Service Link */}
            <div className="rw-grid-2" style={{ marginTop: 14 }}>
              <EField label="Item Name *" error={errors.itemName}>
                <input
                  value={form.itemName}
                  onChange={e => set("itemName", e.target.value)}
                  style={inp("itemName")}
                />
              </EField>
              <EField label="Vendor">
                <input
                  value={form.vendor}
                  onChange={e => set("vendor", e.target.value)}
                  style={inp("")}
                />
              </EField>
              <EField label="Authority">
                <input
                  value={form.authority}
                  onChange={e => set("authority", e.target.value)}
                  style={inp("")}
                />
              </EField>
              <EField label="Service Link">
                <input
                  type="url"
                  value={form.serviceLink}
                  onChange={e => set("serviceLink", e.target.value)}
                  style={inp("")}
                  placeholder="https://..."
                />
              </EField>
            </div>
 
            {/* Description */}
            <div style={{ marginTop: 14 }}>
              <EField label="Description & Remarks" error={errors.description}>
                <textarea
                  value={form.description}
                  onChange={e => set("description", e.target.value)}
                  style={{ ...inp("description"), resize: "vertical", minHeight: 70 }}
                />
                <div style={{ fontSize: 11, color: words > 150 ? "var(--danger)" : "var(--ink-subtle)",
                              textAlign: "right", marginTop: 2 }}>
                  {words} / 150 words
                </div>
              </EField>
            </div>
 
            {/* Credentials */}
            <div style={{ marginTop: 14, background: "var(--warning-bg)", border: "1px solid var(--warning-border)",
                          borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--warning)", marginBottom: 12 }}>
                Credentials{" "}
                <span style={{ fontSize: 11, fontWeight: 400, color: "var(--warning)" }}>
                  (visible to renewer only)
                </span>
              </div>
              <div className="rw-grid-2">
                <EField label="Username">
                  <input
                    value={form.credentialUsername}
                    onChange={e => set("credentialUsername", e.target.value)}
                    style={inp("")}
                    placeholder="admin@example.com"
                  />
                </EField>
                <EField label="Password (Confidential)">
                  <div style={{ position: "relative" }}>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={form.credentialPassword}
                      onChange={e => set("credentialPassword", e.target.value)}
                      style={{ ...inp(""), paddingRight: 44 }}
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(p => !p)}
                      style={{ position: "absolute", right: 10, top: "50%",
                               transform: "translateY(-50%)", background: "none",
                               border: "none", cursor: "pointer", fontSize: 14, color: "var(--ink-muted)" }}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </EField>
              </div>
            </div>
 
            {/* Attachments */}
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink-strong)", marginBottom: 10 }}>
                Attachments (optional)
              </div>
              {[1, 2].map(n => (
                <div key={n} style={{ marginBottom: n === 1 ? 12 : 0 }}>
                  <EField label={`Attachment ${n}`}>
                    <input
                      type="url"
                      value={form[`attachment${n}Link`]}
                      onChange={e => set(`attachment${n}Link`, e.target.value)}
                      style={inp("")}
                      placeholder="Paste a Drive / web link"
                    />
                  </EField>
                </div>
              ))}
            </div>
 
          </ESection>
 
          {/* ══════════════════════════════════════════════════════════════
              SECTION 2 — Renewer Details
          ══════════════════════════════════════════════════════════════ */}
          <ESection title="Renewer Details">
            <EField label="Select Renewer">
              <EmployeePicker
                employees={employees}
                value={selectedRenewer}
                onChange={handleRenewerSelect}
                placeholder="Search renewer"
              />
            </EField>
            <div className="rw-grid-3" style={{ marginTop: 14 }}>
              <EField label="Renewer Name">
                <input value={form.renewerName}       readOnly style={ro()} />
              </EField>
              <EField label="Department">
                <input value={form.renewerDepartment} readOnly style={ro()} />
              </EField>
              <EField label="Email">
                <input value={form.renewerEmail}      readOnly style={ro()} />
              </EField>
            </div>
          </ESection>
 
          {/* ══════════════════════════════════════════════════════════════
              SECTION 3 — User Details
          ══════════════════════════════════════════════════════════════ */}
          <ESection title="User Details">
            <EField label="Employee">
              <EmployeePicker
                employees={employees}
                value={selectedEmployee}
                onChange={handleEmployeeSelect}
                placeholder="Search employee"
              />
            </EField>
            <div className="rw-grid-2" style={{ marginTop: 14 }}>
              <EField label="Employee ID">
                <input value={form.empId}           readOnly style={ro()} />
              </EField>
              <EField label="Department">
                <input value={form.department}       readOnly style={ro()} />
              </EField>
              <EField label="Designation">
                <input value={form.designation}      readOnly style={ro()} />
              </EField>
              <EField label="Email">
                <input value={form.email}            readOnly style={ro()} />
              </EField>
              <EField label="Reporting Manager">
                <input value={form.reportingManager} readOnly style={ro()} />
              </EField>
            </div>
 
            {/* CC multi-select */}
            <div style={{ marginTop: 14 }}>
              <EField label="CC To (Send Mail)">
                <EmployeeMultiPicker
                  employees={employees}
                  value={form.ccRecipients}
                  onChange={list => setForm(f => ({ ...f, ccRecipients: list }))}
                  fixed={DEFAULT_CC}
                placeholder="Search and add people to CC"
                />
                {form.ccRecipients.length > 0 && (
                  <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 4 }}>
                    {form.ccRecipients.length} person{form.ccRecipients.length > 1 ? "s" : ""} selected
                  </div>
                )}
              </EField>
            </div>
 
            {/* Warranty user fields */}
            {form.category === "Warranty" && (
              <div className="rw-grid-2" style={{ marginTop: 14 }}>
                <EField label="Assigned User">
                  <EmployeePicker
                    employees={employees}
                    value={selectedUser}
                    onChange={emp => setForm(f => ({ ...f, userPerson: emp?.Emp_name || "", userDepartment: emp?.Department || "" }))}
                    placeholder="Search user"
                  />
                </EField>
                <EField label="User Department">
                  <input value={form.userDepartment} readOnly style={ro()} />
                </EField>
              </div>
            )}
          </ESection>
 
          {/* ══════════════════════════════════════════════════════════════
              SECTION 4 — Reminders
          ══════════════════════════════════════════════════════════════ */}
          <ESection title="Reminders">
            <div className="rw-grid-3">
 
              <EField label="Start Date *" error={errors.startDate}>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={e => set("startDate", e.target.value)}
                  style={inp("startDate")}
                />
              </EField>
 
              <EField label="Renewal Frequency *" error={errors.frequency}>
                <select
                  value={form.frequency}
                  onChange={e => set("frequency", e.target.value)}
                  style={sel("frequency")}
                >
                  <option value="">Select frequency</option>
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Half Yearly">Half Yearly</option>
                  <option value="Annually">Annually</option>
                  <option value="Other">Other (Custom Date)</option>
                </select>
              </EField>
 
              {/* Duration — only for Monthly / Annually */}
              {["Monthly", "Annually"].includes(form.frequency) &&
                FREQ_COUNT_OPTIONS[form.frequency] && (
                  <EField label={`Duration (${form.frequency})`}>
                    <select
                      value={form.frequencyCount}
                      onChange={e => set("frequencyCount", +e.target.value)}
                      style={sel("")}
                    >
                      {FREQ_COUNT_OPTIONS[form.frequency].map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </EField>
              )}
 
              {/* Custom end date for "Other" */}
              {form.frequency === "Other" && (
                <EField label="Service End Date *" error={errors.customEndDate}>
                  <input
                    type="date"
                    value={form.customEndDate}
                    onChange={e => set("customEndDate", e.target.value)}
                    style={inp("customEndDate")}
                  />
                </EField>
              )}
 
              <EField label="End Date (Auto-Calculated)">
                <input
                  value={endDate ? fmtDate(endDate) : ""}
                  readOnly
                  style={ro({ color: "var(--success)" })}
                  placeholder="Set start date & frequency"
                />
              </EField>
 
              <EField label="1st Reminder (Days Before)">
                <input
                  type="number" min="0"
                  value={form.reminder1Days}
                  onChange={e => set("reminder1Days", +e.target.value)}
                  style={inp("")}
                />
              </EField>
              <EField label="2nd Reminder (Days Before)">
                <input
                  type="number" min="0"
                  value={form.reminder2Days}
                  onChange={e => set("reminder2Days", +e.target.value)}
                  style={inp("")}
                />
              </EField>
              <EField label="Final Reminder (Days Before)">
                <input
                  type="number" min="0"
                  value={form.reminderFinalDays}
                  onChange={e => set("reminderFinalDays", +e.target.value)}
                  style={inp("")}
                />
              </EField>
            </div>
 
            {/* Reminder preview */}
            {endDate && (
              <ReminderPreview items={[
                    { label: "End Date",                              date: endDate },
                    { label: `1st (${form.reminder1Days}d before)`,   date: rDate(form.reminder1Days) },
                    { label: `2nd (${form.reminder2Days}d before)`,   date: rDate(form.reminder2Days) },
                    { label: `Final (${form.reminderFinalDays}d)`,    date: rDate(form.reminderFinalDays) },
                  ].map(({ label, date }) => ({ label, date: date ? fmtDate(date) : "" }))} />
            )}
          </ESection>
 
 
          {saveError && <div className="bo-err">{saveError}</div>}
          <div className="bo-form-actions" style={{ borderTop: "1px solid var(--divider)", paddingTop: 20 }}>
            <button type="button" className="bo-primary" onClick={handleSave} disabled={saving}>{saving ? "Saving…" : "Save Changes"}</button>
            <button type="button" className="bo-secondary" onClick={onClose}>Cancel</button>
          </div>
        </div>
  );
}
 
// Field groups of the edit form.
 
function ESection({ title, children }) {
  return <FormSection title={title}>{children}</FormSection>;
}
 
// "Category *" → a label with a red asterisk.
function EField({ label, error, children }) {
  const required = label.endsWith(" *");
  return <FormField label={required ? label.slice(0, -2) : label} error={error} required={required}>{children}</FormField>;
}

// ────────────────────────────────────────────────────────
// RENEWAL ITEMS MASTER — Brisk Olive norm (like Tickets / Travel):
//   /                       active items (list page)
//   /?tab=archived          archive
//   /?item=ID               record page (active or archived)
//   /?item=ID&edit=1        edit the item
//   /?item=ID&update=1      record a renewal (also the old ?update=ID email link)
//   /?new=1                 new item
// ────────────────────────────────────────────────────────

const STATUS_WORD = { overdue: "Overdue", due: "Due", not_yet_due: "Not Yet Due" };
const STATUS_TONE = { overdue: "danger", due: "info", not_yet_due: "" };
const STATUS_ORDER = { overdue: 0, due: 1, not_yet_due: 2 };

// The date computeStatus works from: the latest renewal's new expiry if it
// was renewed, else the item's end date.
const nextDate = (r, ev) => (ev && ev.renewal_required === "Yes" && ev.new_expiry_date ? ev.new_expiry_date : r.endDate) || "";
const dayTime = (d) => { const t = d ? toDay(new Date(d)).getTime() : NaN; return Number.isNaN(t) ? Infinity : t; };
const ymd = (d) => (d ? fmtISO(d) : "");
const todayYmd = () => fmtISO(toDay(new Date()));
const inMonth = (d, offset) => {
  if (!d) return false;
  const x = new Date(d), n = new Date();
  const m = new Date(n.getFullYear(), n.getMonth() + offset, 1);
  return x.getFullYear() === m.getFullYear() && x.getMonth() === m.getMonth();
};
const monthName = (d) => (d ? fmtDate(d).replace(/^\d+\s/, "") : "No Date");
const durationLabel = (r) =>
  (FREQ_COUNT_OPTIONS[r.frequency] || []).find((o) => o.value === r.frequencyCount)?.label || "";
const reminderOn = (r, days, ev) => {
  const end = nextDate(r, ev);
  return end && days != null ? fmtDate(addDays(new Date(end), -days)) : "";
};
const dueIn = (d) => {
  if (!d) return "";
  const n = daysBetween(toDay(new Date()), toDay(new Date(d)));
  if (n < 0) return `${Math.abs(n)} day${n === -1 ? "" : "s"} overdue`;
  if (n === 0) return "Today";
  return `In ${n} day${n === 1 ? "" : "s"}`;
};

const ACTIVE_KPIS = [
  { key: "all", label: "Total", test: () => true },
  { key: "not_yet_due", label: "Not Yet Due", test: (r) => r._status === "not_yet_due" },
  { key: "due", label: "Due", tone: "info", test: (r) => r._status === "due" },
  { key: "overdue", label: "Overdue", tone: "danger", test: (r) => r._status === "overdue" },
];
const ARCHIVE_KPIS = [{ key: "all", label: "Total", test: () => true }];

const FREQUENCIES = ["Monthly", "Quarterly", "Half Yearly", "Annually", "Other"];
const byValue = (list, key, label) =>
  [...new Set(list.map((r) => r[key]).filter(Boolean))].sort().map((v) => ({ key: `${key}:${v}`, label: v, test: (r) => r[key] === v }));

function filterGroupsFor(archive, list) {
  const category = { key: "category", label: "Category", options: byValue(list, "category") };
  if (archive) {
    return [
      category,
      {
        key: "closed", label: "Closed", options: [
          { key: "c:month", label: "Closed This Month", test: (r) => inMonth(r.closedAt, 0) },
          { key: "c:last", label: "Closed Last Month", test: (r) => inMonth(r.closedAt, -1) },
          { key: "c:year", label: "Closed This Year", test: (r) => r.closedAt && new Date(r.closedAt).getFullYear() === new Date().getFullYear() },
        ],
      },
    ];
  }
  return [
    {
      key: "status", label: "Status", options: [
        { key: "s:not_yet_due", label: "Not Yet Due", test: (r) => r._status === "not_yet_due" },
        { key: "s:due", label: "Due", test: (r) => r._status === "due" },
        { key: "s:overdue", label: "Overdue", test: (r) => r._status === "overdue" },
      ],
    },
    category,
    { key: "frequency", label: "Frequency", options: FREQUENCIES.map((f) => ({ key: `f:${f}`, label: f, test: (r) => r.frequency === f })) },
    {
      key: "next", label: "Next Renewal", options: [
        { key: "n:7", label: "Next 7 Days", test: (r) => r._next >= todayYmd() && daysBetween(toDay(new Date()), toDay(new Date(r._next))) <= 7 },
        { key: "n:30", label: "Next 30 Days", test: (r) => r._next >= todayYmd() && daysBetween(toDay(new Date()), toDay(new Date(r._next))) <= 30 },
        { key: "n:month", label: "This Month", test: (r) => inMonth(r._next, 0) },
        { key: "n:next", label: "Next Month", test: (r) => inMonth(r._next, 1) },
        { key: "n:past", label: "Date Passed", test: (r) => !!r._next && r._next < todayYmd() },
      ],
    },
  ];
}

const ACTIVE_GROUP_BYS = [
  { key: "status", label: "Status", value: (r) => STATUS_WORD[r._status] },
  { key: "category", label: "Category", value: (r) => r.category || "Not Set" },
  { key: "subcategory", label: "Subcategory", value: (r) => r.subcategory || "Not Set" },
  { key: "renewer", label: "Renewer", value: (r) => r.renewerName || "Not Set" },
  { key: "frequency", label: "Frequency", value: (r) => r.frequency || "Not Set" },
  { key: "month", label: "Next Renewal Month", value: (r) => monthName(r._next) },
];
const ARCHIVE_GROUP_BYS = [
  { key: "category", label: "Category", value: (r) => r.category || "Not Set" },
  { key: "renewer", label: "Responsible", value: (r) => r.responsible || "Not Set" },
  { key: "month", label: "Closed Month", value: (r) => monthName(r.closedAt) },
];

const SEARCH_FIELDS = [
  { field: "all", label: "Item" },
  { field: "renewer", label: "Renewer" },
  { field: "vendor", label: "Vendor" },
  { field: "user", label: "User" },
];
const searchMatch = (r, field, q) => {
  if (field === "renewer") return includesText(q, r.renewerName, r.renewerEmail);
  if (field === "vendor") return includesText(q, r.vendor);
  if (field === "user") return includesText(q, r.empName, r.userPerson);
  return includesText(q, r.id, r.itemName, r.vendor, r.category, r.subcategory, r.renewerName, r.empName, r.description);
};

const idNum = (r) => +((r.id || "").match(/(\d+)$/) || [])[1] || 0;
const StatusPill = ({ status }) => <Pill tone={STATUS_TONE[status]}>{STATUS_WORD[status]}</Pill>;
const Score = ({ value }) => <span className={value < 0 ? "bo-neg" : undefined} style={{ fontWeight: 600 }}>{minus(value)}</span>;

const COMMON_COLUMNS = {
  id: { key: "id", label: "Item ID", sortValue: idNum, cell: (r) => <span className="bo-strong">{r.id}</span> },
  item: {
    key: "item", label: "Item", className: "bo-wrap", sortValue: (r) => r.itemName.toLowerCase(),
    cell: (r) => <><span style={{ color: "var(--ink-body)" }}>{r.itemName}</span>{r.subcategory && <span className="bo-sub">{r.subcategory}</span>}</>,
  },
  category: { key: "category", label: "Category", sortValue: (r) => r.category.toLowerCase(), cell: (r) => r.category || <span className="bo-dash">—</span> },
  cost: { key: "cost", label: "Cost", num: true, className: "bo-num", sortValue: (r) => +r.cost || 0, cell: (r) => (r.cost ? money(r.cost) : <span className="bo-dash">—</span>) },
};
const ACTIVE_COLUMNS = [
  COMMON_COLUMNS.id,
  COMMON_COLUMNS.item,
  COMMON_COLUMNS.category,
  { key: "renewer", label: "Renewer", sortValue: (r) => r.renewerName.toLowerCase(), cell: (r) => r.renewerName || <span className="bo-dash">—</span> },
  { key: "start", label: "Service Start", num: true, className: "bo-num", sortValue: (r) => r.startDate, cell: (r) => <DateCell date={r.startDate && fmtDate(r.startDate)} /> },
  { key: "next", label: "Next Renewal", num: true, className: "bo-num", sortValue: (r) => dayTime(r._next), cell: (r) => <DateCell date={r._next && fmtDate(r._next)} time={dueIn(r._next)} /> },
  { key: "status", label: "Status", sortValue: (r) => STATUS_ORDER[r._status], cell: (r) => <StatusPill status={r._status} /> },
  { key: "score", label: "Score", num: true, className: "bo-num", sortValue: (r) => r._score, cell: (r) => <Score value={r._score} /> },
  COMMON_COLUMNS.cost,
  { key: "recorded", label: "Recorded On", num: true, className: "bo-num", sortValue: (r) => +new Date(r.createdAt || 0), cell: (r) => <DateCell date={r.createdAt && fmtDate(r.createdAt)} time={r.createdAt && fmtTime(r.createdAt)} /> },
];
const ARCHIVE_COLUMNS = [
  COMMON_COLUMNS.id,
  COMMON_COLUMNS.item,
  COMMON_COLUMNS.category,
  { key: "responsible", label: "Responsible", sortValue: (r) => r.responsible.toLowerCase(), cell: (r) => r.responsible || <span className="bo-dash">—</span> },
  { key: "end", label: "End Date", num: true, className: "bo-num", sortValue: (r) => r.endDate, cell: (r) => <DateCell date={r.endDate && fmtDate(r.endDate)} /> },
  { key: "closed", label: "Closed On", num: true, className: "bo-num", sortValue: (r) => +new Date(r.closedAt || 0), cell: (r) => <DateCell date={r.closedAt && fmtDate(r.closedAt)} /> },
  COMMON_COLUMNS.cost,
];

// Active list default: Overdue, Due, Not Yet Due; earliest date first.
const byUrgency = (a, b) => STATUS_ORDER[a._status] - STATUS_ORDER[b._status] || dayTime(a._next) - dayTime(b._next);
const byClosed = (a, b) => new Date(b.closedAt || 0) - new Date(a.closedAt || 0);

export default function Dashboard() {
  const { user } = useContext(UserContext);
  const [params, setParams] = useSearchParams();
  const archive = params.get("tab") === "archived";
  const legacyUpdate = params.get("update");
  const itemId = params.get("item") || (legacyUpdate && legacyUpdate !== "1" ? legacyUpdate : null);
  const mode = params.get("edit") ? "edit" : legacyUpdate ? "update" : "view";
  const isNew = params.get("new") === "1";
  const listName = archive ? "Archive" : "Renewal Items";
  const go = (extra = {}) => setParams({ ...(archive ? { tab: "archived" } : {}), ...extra });

  const [renewals, setRenewals] = useState([]);
  const [archived, setArchived] = useState([]);
  const [latestEventMap, setLatestEventMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const list = useListState([archive]);
  const { view, sort, selected, reset } = list;

  const fetchRenewals = useCallback(async () => {
    try {
      const [renewRes, arRes, evRes] = await Promise.all([
        fetch(`${API}/api/renewals`),
        fetch(`${API}/api/renewals/archived/list`),
        fetch(`${API}/api/renewal-events`),
      ]);
      const [renewData, arData, evData] = await Promise.all([renewRes.json(), arRes.json(), evRes.json()]);
      if (renewData.success) setRenewals(renewData.data.map(mapRenewal));
      if (arData.success) setArchived(arData.data.map(mapRenewal));
      if (evData.success) setLatestEventMap(buildLatestEventMap(evData.data));
      setLoadError(renewData.success ? "" : renewData.message || "Could not load renewal items");
    } catch (err) {
      setLoadError("Could not load renewal items. Check your connection.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchRenewals(); }, [fetchRenewals]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reset(); }, [archive]);

  // Status, score and next date worked out once per load.
  const enrich = useCallback((r) => {
    const ev = latestEventMap[r.id] ?? null;
    return { ...r, _id: r.id, _event: ev, _status: computeStatus(r, ev), _score: computeItemScore(r, ev), _next: ymd(nextDate(r, ev)) };
  }, [latestEventMap]);
  const active = useMemo(() => renewals.map(enrich), [renewals, enrich]);
  const archivedRows = useMemo(() => archived.map(enrich), [archived, enrich]);
  const base = archive ? archivedRows : active;

  const kpis = archive ? ARCHIVE_KPIS : ACTIVE_KPIS;
  const filterGroups = useMemo(() => filterGroupsFor(archive, base), [archive, base]);
  const groupBys = archive ? ARCHIVE_GROUP_BYS : ACTIVE_GROUP_BYS;
  const columns = archive ? ARCHIVE_COLUMNS : ACTIVE_COLUMNS;
  const rows = useMemo(
    () => sortRows(filterRows(base, view, { kpis, filterGroups, searchMatch }), sort, columns, archive ? byClosed : byUrgency),
    [base, view, sort, kpis, filterGroups, columns, archive]
  );
  const counts = useMemo(() => Object.fromEntries(kpis.map((k) => [k.key, base.filter(k.test).length])), [kpis, base]);

  const frame = (children) => (
    <div className="bo bo-page">
      <TopBar
        menus={[
          { label: "Active Items", to: "/", active: !archive },
          { label: "Archive", to: "/?tab=archived", active: archive },
        ]}
      />
      {children}
    </div>
  );

  // ── New item ───────────────────────────────────────────────────────────
  if (isNew) {
    return frame(
      <>
        <RecordPanel listName={listName} onBack={() => go()} recordName="New" />
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <h2 className="bo-rec-name" style={{ marginBottom: 20 }}>New Renewal Item</h2>
            <NewForm
              onSave={(saved) => { fetchRenewals().then(() => setParams(saved?.item_id ? { item: saved.item_id } : {})); }}
              onCancel={() => go()}
            />
          </article>
        </div>
      </>
    );
  }

  // ── Record page ────────────────────────────────────────────────────────
  if (itemId) {
    const inActive = active.find((r) => r.id === itemId);
    const item = inActive || archivedRows.find((r) => r.id === itemId) || null;
    const index = rows.findIndex((r) => r.id === itemId);
    const toItem = (extra = {}) => go({ item: itemId, ...extra });
    return frame(
      <ItemRecord
        key={itemId}
        item={item}
        isArchived={!!item && !inActive}
        mode={mode}
        loading={loading}
        listName={listName}
        position={index >= 0 ? { index, total: rows.length } : null}
        onPrev={() => index > 0 && go({ item: rows[index - 1].id })}
        onNext={() => index >= 0 && index < rows.length - 1 && go({ item: rows[index + 1].id })}
        onBack={() => go()}
        onView={() => toItem()}
        onEdit={() => toItem({ edit: "1" })}
        onUpdate={() => toItem({ update: "1" })}
        onChanged={fetchRenewals}
      />
    );
  }

  // ── List page ──────────────────────────────────────────────────────────
  const grouping = groupBys.find((g) => g.key === view.groupBy);

  const exportSelected = () => {
    const chosen = rows.filter((r) => selected.has(r._id));
    downloadCsv(
      `${archive ? "renewal-archive" : "renewal-items"}-${todayYmd()}.csv`,
      ["Item ID", "Item", "Category", "Subcategory", "Vendor", "Renewer", "Renewer Email", "User", "Service Start", "End Date",
        "Next Renewal", "Frequency", "Status", "Score", "Cost", archive ? "Closed On" : "Recorded On"],
      chosen.map((r) => [r.id, r.itemName, r.category, r.subcategory, r.vendor, r.renewerName, r.renewerEmail, r.empName,
        fmtDate(r.startDate), fmtDate(r.endDate), archive ? "" : fmtDate(r._next), r.frequency, archive ? "Archived" : STATUS_WORD[r._status],
        archive ? "" : r._score, r.cost || "", fmtDate(archive ? r.closedAt : r.createdAt)])
    );
  };


  return frame(
    <>
      <ListPanel
        title={listName}
        kpis={kpis}
        counts={counts}
        list={list}
        filterGroups={filterGroups}
        groupBys={groupBys}
        searchFields={SEARCH_FIELDS}
        searchPlaceholder="Search item, vendor, category, renewer…"
        favoritesKey={`bo.favorites.renewals.${archive ? "archive" : "active"}.${user?.email || ""}`}
        primary={
          <button className="bo-primary" type="button" onClick={() => setParams({ new: "1" })}>
            <Icon name="plus" size={14} strokeWidth={3} />New Renewal Item
          </button>
        }
        actions={[{ label: "Export", onClick: exportSelected }]}
        total={rows.length}
        grouping={grouping}
      />
      <ListTable
        list={list}
        rows={rows}
        columns={columns}
        grouping={grouping}
        onOpen={(r) => go({ item: r.id })}
        rowLabel={(r) => r.id}
        loading={loading}
        loadingText="Loading renewal items…"
        error={loadError}
        emptyText={base.length ? "No items match this search." : archive ? "Nothing archived yet." : "No renewal items yet."}
      />
    </>
  );
}

// ── Record page (FormPageTemplate) ────────────────────────────────────────
function ItemRecord({ item: r, isArchived, mode, loading, listName, position, onPrev, onNext, onBack, onView, onEdit, onUpdate, onChanged }) {
  const [tab, setTab] = useState("details");
  const [events, setEvents] = useState(null);
  const [discontinuing, setDiscontinuing] = useState(false);
  const [notice, setNotice] = useState("");

  const id = r?.id;
  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    fetch(`${API}/api/renewal-events?item_id=${encodeURIComponent(id)}`)
      .then((res) => res.json())
      .then((d) => { if (!cancelled) setEvents(d.success ? d.data : []); })
      .catch(() => { if (!cancelled) setEvents([]); });
    return () => { cancelled = true; };
  }, [id, mode]);

  const recordName = r ? (mode === "edit" ? `${r.id} · Edit` : mode === "update" ? `${r.id} · Record Renewal` : r.id) : "Item";
  const panel = (actions) => (
    <RecordPanel position={mode === "view" ? position : undefined} onPrev={onPrev} onNext={onNext} listName={listName} onBack={onBack} recordName={recordName}>
      {actions}
    </RecordPanel>
  );

  if (!r) {
    return (
      <>
        {panel()}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>{loading ? "Loading item…" : "This item doesn't exist or was removed."}</p>
          </article>
        </div>
      </>
    );
  }

  if (mode === "edit" && !isArchived) {
    return (
      <>
        {panel()}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <h2 className="bo-rec-name" style={{ marginBottom: 20 }}>{r.itemName}</h2>
            <EditForm renewal={r} onClose={onView} onSaved={() => { onChanged(); onView(); }} />
          </article>
        </div>
      </>
    );
  }

  if (mode === "update" && !isArchived) {
    return (
      <>
        {panel()}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <h2 className="bo-rec-name" style={{ marginBottom: 4 }}>{r.itemName}</h2>
            <div className="bo-rec-sub" style={{ marginBottom: 20 }}>Record a renewal, or discontinue the item.</div>
            <UpdateForm embedded preSelectedItem={r} onSave={() => { onChanged(); onView(); }} onCancel={onView} />
          </article>
        </div>
      </>
    );
  }

  const ev = r._event;
  const empty = <span className="bo-empty">Not provided</span>;
  const val = (v) => (v === "" || v == null ? empty : v);
  const link = (href) => (href ? <a href={href} target="_blank" rel="noopener noreferrer">{href}</a> : empty);
  const history = events || [];
  const stages = isArchived ? ["Active", "Archived"] : ["Not Yet Due", "Due", "Overdue"];
  const current = isArchived ? "Archived" : STATUS_WORD[r._status];

  return (
    <>
      {panel(
        <>
          <div>
            {!isArchived && <button className="bo-primary" type="button" onClick={onUpdate}>Record Renewal</button>}
          </div>
          <div className="bo-segs">
            <button className="bo-seg" type="button" style={{ height: 28 }} onClick={() => window.print()}>Print</button>
            {!isArchived && (
              <ActionMenu seg items={[
                { label: "Edit", onClick: onEdit },
                { label: "Discontinue", onClick: () => { setDiscontinuing(true); setTab("details"); }, danger: true },
              ]} />
            )}
          </div>
          <span />
        </>
      )}

      <div className="bo-sheet-ground">
        <article className="bo-sheet">
          <div className="bo-stagebar">
            <div className="bo-stages">
              {stages.map((s) => <span key={s} className="bo-stage" aria-current={current === s ? "step" : undefined}>{s}</span>)}
            </div>
            <span>{isArchived ? <Pill>Archived</Pill> : <StatusPill status={r._status} />}</span>
          </div>

          <div className="bo-rec-head">
            <div style={{ minWidth: 0, flex: "1 1 360px" }}>
              <h2 className="bo-rec-name">{r.itemName}</h2>
              <div className="bo-rec-sub">{[r.id, r.category, r.subcategory].filter(Boolean).join(" · ")}</div>
              <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                {r.frequency && <Pill tone="teal">{r.frequency}</Pill>}
                {r.vendor && <Pill>{r.vendor}</Pill>}
              </span>
            </div>
            <div className="bo-stats">
              <div className="bo-stat"><span><b>{isArchived ? fmtDate(r.closedAt) || "—" : fmtDate(r._next) || "—"}</b>{isArchived ? "Closed On" : dueIn(r._next) || "Next Renewal"}</span></div>
              <div className="bo-stat"><span><b>{r.cost ? money(r.cost) : "—"}</b>Cost</span></div>
              <div className="bo-stat"><span><b>{r.renewerName || "—"}</b>Renewer</span></div>
              <div className="bo-stat"><span><b className={r._score < 0 ? "bo-neg" : undefined}>{isArchived ? "—" : minus(r._score)}</b>Score</span></div>
            </div>
          </div>

          <div className="bo-tabs" role="tablist">
            {[["details", "Details"], ["people", "People"], ["history", `Renewal History (${events ? history.length : "…"})`]].map(([k, label]) => (
              <button key={k} className="bo-tab" role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>

          {notice && <div className="bo-callout success"><b>Saved</b><div>{notice}</div></div>}

          {tab === "details" && (
            <div role="tabpanel">
              {discontinuing && !isArchived && (
                <DiscontinueForm
                  item={r}
                  onCancel={() => setDiscontinuing(false)}
                  onDone={() => { setDiscontinuing(false); setNotice(`${r.itemName} moved to the Archive.`); onChanged(); }}
                />
              )}
              {r.description && (
                <div style={{ paddingTop: 24 }}>
                  <h3 className="bo-sec">Description & Remarks</h3>
                  <div className="bo-text">{r.description}</div>
                </div>
              )}
              <div className="bo-cols">
                <section>
                  <h3 className="bo-sec">Item</h3>
                  <dl className="bo-fields">
                    <dt>Item ID</dt><dd>{r.id}</dd>
                    <dt>Category</dt><dd>{val(r.category)}</dd>
                    <dt>Subcategory</dt><dd>{val(r.subcategory)}</dd>
                    <dt>Vendor</dt><dd>{val(r.vendor)}</dd>
                    <dt>Authority</dt><dd>{val(r.authority)}</dd>
                    <dt>Cost</dt><dd>{r.cost ? money(r.cost) : empty}</dd>
                    <dt>Service Link</dt><dd>{link(r.serviceLink)}</dd>
                    <dt>Attachment 1</dt><dd>{link(r.attachment1Link)}</dd>
                    <dt>Attachment 2</dt><dd>{link(r.attachment2Link)}</dd>
                    <dt>Username</dt><dd>{val(r.credentialUsername)}</dd>
                    <dt>Password</dt><dd>{r.credentialPassword ? "••••••••" : empty}</dd>
                  </dl>
                </section>
                <section>
                  <h3 className="bo-sec">Schedule</h3>
                  <dl className="bo-fields">
                    <dt>Service Start</dt><dd>{r.startDate ? fmtDate(r.startDate) : empty}</dd>
                    <dt>End Date</dt><dd>{r.endDate ? fmtDate(r.endDate) : empty}</dd>
                    {ev?.new_expiry_date && <><dt>Renewed Until</dt><dd>{fmtDate(ev.new_expiry_date)}</dd></>}
                    <dt>Frequency</dt><dd>{val(r.frequency)}{durationLabel(r) && ` · ${durationLabel(r)}`}</dd>
                    <dt>1st Reminder</dt><dd>{r.reminder1Days} days before{reminderOn(r, r.reminder1Days, ev) && ` · ${reminderOn(r, r.reminder1Days, ev)}`}</dd>
                    <dt>2nd Reminder</dt><dd>{r.reminder2Days} days before{reminderOn(r, r.reminder2Days, ev) && ` · ${reminderOn(r, r.reminder2Days, ev)}`}</dd>
                    <dt>Final Reminder</dt><dd>{r.reminderFinalDays} day{r.reminderFinalDays === 1 ? "" : "s"} before{reminderOn(r, r.reminderFinalDays, ev) && ` · ${reminderOn(r, r.reminderFinalDays, ev)}`}</dd>
                    <dt>Recorded On</dt><dd>{r.createdAt ? fmtDateTime(r.createdAt) : empty}</dd>
                    {isArchived && <><dt>Closed On</dt><dd>{r.closedAt ? fmtDateTime(r.closedAt) : empty}</dd></>}
                  </dl>
                </section>
              </div>
            </div>
          )}

          {tab === "people" && (
            <div role="tabpanel">
              <div className="bo-cols">
                <section>
                  <h3 className="bo-sec">Renewer</h3>
                  <dl className="bo-fields">
                    <dt>Name</dt><dd>{val(r.renewerName)}</dd>
                    <dt>Department</dt><dd>{val(r.renewerDepartment)}</dd>
                    <dt>Email</dt><dd>{val(r.renewerEmail)}</dd>
                    <dt>CC</dt>
                    <dd>{r.ccRecipients?.length ? <span className="bo-tag-list">{r.ccRecipients.map((c) => <span key={c.id || c.name} className="bo-tag">{c.name}</span>)}</span> : empty}</dd>
                  </dl>
                </section>
                <section>
                  <h3 className="bo-sec">User</h3>
                  <dl className="bo-fields">
                    <dt>Employee</dt><dd>{val(r.empName)}</dd>
                    <dt>Employee ID</dt><dd>{val(r.empId)}</dd>
                    <dt>Department</dt><dd>{val(r.department)}</dd>
                    <dt>Designation</dt><dd>{val(r.designation)}</dd>
                    <dt>Email</dt><dd>{val(r.email)}</dd>
                    <dt>Reporting Manager</dt><dd>{val(r.reportingManager)}</dd>
                    {r.category === "Warranty" && (
                      <>
                        <dt>Assigned User</dt><dd>{val(r.userPerson)}</dd>
                        <dt>User Department</dt><dd>{val(r.userDepartment)}</dd>
                      </>
                    )}
                  </dl>
                </section>
              </div>
            </div>
          )}

          {tab === "history" && <HistoryTable events={events} />}
        </article>
      </div>
    </>
  );
}

// Renewal events for one item, newest first.
function HistoryTable({ events }) {
  if (!events) return <div className="bo-help" style={{ paddingTop: 16 }}>Loading renewal history…</div>;
  if (!events.length) return <div className="bo-help" style={{ paddingTop: 16, fontSize: 14 }}>No renewals recorded yet.</div>;
  return (
    <div className="bo-table-wrap" style={{ marginTop: 20, border: "1px solid var(--divider)", borderRadius: 6 }}>
      <table className="bo-table">
        <thead>
          <tr>
            {[["Event"], ["Decision"], ["Timeliness"], ["Previous Expiry", 1], ["Renewed On", 1], ["New Expiry", 1], ["Amount", 1], ["Payment Mode"], ["Renewed By"], ["Recorded On", 1]].map(([h, num]) => (
              <th key={h} className={`bo-th ${num ? "bo-num" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {events.map((e, i) => {
            // Stored as "Renew" / "Discontinue"; older records used "Yes" / "No".
            const renewed = e.renewal_required === "Renew" || e.renewal_required === "Yes";
            const prev = e.prev_expiry_date ? toDay(new Date(e.prev_expiry_date)) : null;
            const on = e.new_renewal_date ? toDay(new Date(e.new_renewal_date)) : null;
            const late = renewed && prev && on && on > prev ? daysBetween(prev, on) : 0;
            return (
              <tr key={e._id} className="bo-row" style={{ cursor: "default" }}>
                <td className="bo-td"><span className="bo-strong">{e.event_id}</span>{i === 0 && <span className="bo-sub">Latest</span>}</td>
                <td className="bo-td"><Pill tone={renewed ? "success" : "danger"}>{renewed ? "Renewed" : ["No", "Discontinue"].includes(e.renewal_required) ? "Discontinued" : e.renewal_required || "Not Set"}</Pill></td>
                <td className="bo-td">
                  {renewed ? <><Pill tone="success">Done</Pill><span className="bo-note">{late ? `Late · ${minus(-late)}` : "In time"}</span></> : <span className="bo-dash">—</span>}
                </td>
                <td className="bo-td bo-num"><DateCell date={e.prev_expiry_date && fmtDate(e.prev_expiry_date)} /></td>
                <td className="bo-td bo-num"><DateCell date={e.new_renewal_date && fmtDate(e.new_renewal_date)} /></td>
                <td className="bo-td bo-num"><DateCell date={e.new_expiry_date && fmtDate(e.new_expiry_date)} /></td>
                <td className="bo-td bo-num">{e.renewal_amount ? money(e.renewal_amount) : <span className="bo-dash">—</span>}</td>
                <td className="bo-td">{e.payment_mode || <span className="bo-dash">—</span>}</td>
                <td className="bo-td">{e.renewed_by || <span className="bo-dash">—</span>}</td>
                <td className="bo-td bo-num"><DateCell date={e.createdAt && fmtDate(e.createdAt)} time={e.createdAt && fmtTime(e.createdAt)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Move an item to the Archive, with a reason.
function DiscontinueForm({ item, onCancel, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!reason.trim()) return setError("Give a reason for discontinuing.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/renewals/${item.id}/archive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json();
      if (data.success) onDone();
      else setError(data.message || "Could not discontinue the item");
    } catch {
      setError("Could not discontinue the item. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bo-form" style={{ background: "var(--surface)", borderColor: "var(--danger-border)" }}>
      <h3 className="bo-sec" style={{ margin: 0 }}>Discontinue {item.itemName}</h3>
      <span className="bo-help" style={{ fontSize: 14 }}>The item moves to the Archive and its reminders stop.</span>
      <div className="bo-field">
        <label>Reason<span className="req">*</span></label>
        <textarea className="bo-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Service no longer needed, replaced by another tool" />
      </div>
      {error && <div className="bo-err">{error}</div>}
      <div className="bo-form-actions">
        <button className="bo-secondary bo-danger-btn" type="button" disabled={busy} onClick={submit}>{busy ? "Discontinuing…" : "Discontinue"}</button>
        <button className="bo-secondary" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
