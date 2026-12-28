import React, { useState, useEffect } from "react";
import { SearchInput } from "../components/ListControls";
import { EmployeePicker, EmployeeMultiPicker, findEmployee, DEFAULT_CC } from "../components/EmployeePicker";
import { normInput, normSelect, normReadOnly, FormSection, FormField, ReminderPreview } from "../bo/formKit";


const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

const FREQ_COUNT_OPTIONS = {
  Monthly:       Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1} Month${i > 0 ? "s" : ""}`,       value: i + 1 })),
  Quarterly:     Array.from({ length: 4  }, (_, i) => ({ label: `${i + 1} Quarter${i > 0 ? "s" : ""}`,     value: (i + 1) * 3 })),
  "Half Yearly": Array.from({ length: 4  }, (_, i) => ({ label: `${i + 1} Half Year${i > 0 ? "s" : ""}`,   value: (i + 1) * 6 })),
  Annually:      Array.from({ length: 5  }, (_, i) => ({ label: `${i + 1} Year${i > 0 ? "s" : ""}`,        value: (i + 1) * 12 })),
};

// ── Date helpers ──────────────────────────────────────────
const addMonths = (d, n) => { const r = new Date(d); r.setMonth(r.getMonth() + n); return r; };
const fmtISO    = (d)    => d ? new Date(d).toISOString().split("T")[0] : "";
const fmtDate   = (d)    => d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

const BLANK = {
  // item info
  item_id: "", item_name: "", category: "", subcategory: "",
  description: "",
  // service & credentials (mirrors NewForm)
  vendor: "", serviceLink: "",
  credentialUsername: "", credentialPassword: "",
  attachment1Link: "", attachment2Link: "",
  // previous dates
  prev_start_date: "", prev_expiry_date: "",
  // renewal decision
  renewal_required: "",
  // new renewal details
  new_renewal_date: "", frequency: "", frequencyCount: 1,
  customEndDate: "", new_expiry_date: "",
  reminder1Days: 30, reminder2Days: 10, reminderFinalDays: 1,
  // renewer
  renewerName: "", renewerDepartment: "", renewerEmail: "",
  selectedRenewerId: "",
  // user/employee
  selectedEmployeeId: "",
  empName: "", empId: "", department: "", designation: "",
  email: "", reportingManager: "",
  ccRecipients: DEFAULT_CC, // DA Automation is on every renewal mail
  userPerson: "", userDepartment: "",
  // payment
  authority: "", renewal_amount: "", payment_mode: "",
  card_holder: "", invoice_ref: "", proof_link: "",
  // closure
  close_reason: "",
};

// ────────────────────────────────────────────────────────
// UPDATE FORM  (Record Renewal Event)
// ────────────────────────────────────────────────────────
// embedded: just the form, for the Renewal Items record page (/?item=ID&update=1).
// Otherwise a pop-up over Renewals Records.
export default function UpdateForm({ onSave, onCancel, preSelectedItem = null, embedded = false }) {
  const [form,         setForm]         = useState(BLANK);
  const [errors,       setErrors]       = useState({});
  const [items,        setItems]        = useState([]);
  const [nextId,       setNextId]       = useState("");
  const [loading,      setLoading]      = useState(false);
  const [employees,    setEmployees]    = useState([]);
  const [search,       setSearch]       = useState(""); // filters the item picker
  const [showPassword, setShowPassword] = useState(false);
  const [saveError,    setSaveError]    = useState("");
  // Head of Admin — the default renewer (from the local role list).
  const [adminHead,    setAdminHead]    = useState(null);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // ── Filtered item search ──────────────────────────────
  const visibleItems = items.filter((item) => {
    const q = search.toLowerCase();
    return !q ||
      (item.item_name || "").toLowerCase().includes(q) ||
      (item.item_id   || "").toLowerCase().includes(q) ||
      (item.category  || "").toLowerCase().includes(q);
  });

  // ── Fetch items & next ID & employees ────────────────
  useEffect(() => {
    fetch(`${process.env.REACT_APP_API_URL}/api/renewal-events/items`)
      .then(r => r.json())
      .then(data => { if (data.success) setItems(data.data); })
      .catch(err => console.error("Items fetch error:", err));

    fetch(`${process.env.REACT_APP_API_URL}/api/renewal-events/next-id`)
      .then(r => r.json())
      .then(res => { if (res.success) setNextId(res.event_id); })
      .catch(err => console.error("Next ID fetch error:", err));

    fetch(`${process.env.REACT_APP_API_URL}/api/employee`)
      .then(r => r.json())
      .then(result => {
        // HR-Forms directory, alphabetical (see backend/routes/employeeRoutes.js).
        setEmployees(Array.isArray(result) ? result : []);
      })
      .catch(err => console.error("Employee fetch error:", err));

    // Auto-fill the head of Admin as the default renewer
    fetch(`${process.env.REACT_APP_API_URL}/api/employee/admin-head`)
      .then(r => r.json())
      .then(admin => {
        if (!admin?.name && !admin?.email) return;
        setAdminHead(admin);
        setForm(f => ({
          ...f,
          renewerName:       f.renewerName       || admin.name  || "",
          renewerDepartment: f.renewerDepartment || "Admin",
          renewerEmail:      f.renewerEmail      || admin.email || "",
        }));
      })
      .catch(err => console.error("Admin head fetch error:", err));
  }, []);

  // ── Renewer select ────────────────────────────────────
  const handleRenewerSelect = (emp) => {
    if (!emp) {
      setForm(f => ({ ...f, selectedRenewerId: "", renewerName: "", renewerDepartment: "", renewerEmail: "" }));
      return;
    }
    setForm(f => ({
      ...f,
      selectedRenewerId:  emp._id,
      renewerName:        emp.Emp_name                                      || "",
      renewerDepartment:  emp.Department                                     || "",
      renewerEmail:       emp["desig Email Id"] || emp["Dept Group Email"]   || "",
    }));
  };

  // ── The saved people, found in the (alphabetical) HR-Forms list ──
  const selectedRenewer  = findEmployee(employees, { id: form.selectedRenewerId,  email: form.renewerEmail, name: form.renewerName });
  const selectedEmployee = findEmployee(employees, { id: form.selectedEmployeeId, email: form.email,        name: form.empName });

  // ── New expiry from new_renewal_date + frequency ──────
  const newExpiry = (() => {
    if (form.frequency === "Other") return form.customEndDate || "";
    if (!form.new_renewal_date || !form.frequency) return "";
    const defaultCount = FREQ_COUNT_OPTIONS[form.frequency]?.[0]?.value ?? 12;
    const months = form.frequencyCount || defaultCount;
    return fmtISO(addMonths(new Date(form.new_renewal_date), months));
  })();

  const rDate = (days) => newExpiry ? fmtISO(addDays(new Date(newExpiry), -days)) : "";

  // ── Item selection → autofill ─────────────────────────
  const handleItemSelect = (item_id) => {
    const item = items.find(i => i.item_id === item_id);
    if (!item) {
      setForm({
        ...BLANK,
        renewerName:       adminHead?.name  || "",
        renewerDepartment: "Admin",
        renewerEmail:      adminHead?.email || "",
      });
      return;
    }

    const prevStart  = item.start_date ? new Date(item.start_date) : null;
    const prevExpiry = item.end_date   ? new Date(item.end_date)   : null;

    setForm(f => ({
      ...f,
      item_id:            item.item_id,
      item_name:          item.item_name,
      category:           item.category           || "",
      subcategory:        item.subcategory         || "",
      description:        item.description         || "",

      // ── service & credentials (same field names as NewForm) ──
      vendor:             item.vendor              || "",
      serviceLink:        item.service_link        || "",
      credentialUsername: item.username            || "",
      credentialPassword: item.password            || "",
      attachment1Link:    item.attachment1_link    || "",
      attachment2Link:    item.attachment2_link    || "",

      prev_start_date:    prevStart  ? fmtISO(prevStart)  : "",
      prev_expiry_date:   prevExpiry ? fmtISO(prevExpiry) : "",
      frequency:          item.frequency           || "",

      renewerName:        item.renewer_name        || f.renewerName        || "",
      renewerDepartment:  item.renewer_department  || f.renewerDepartment  || "Admin",
      renewerEmail:       item.renewer_email       || f.renewerEmail       || "",

      selectedEmployeeId: item.selected_employee_id || "",
      empName:            item.emp_name            || "",
      empId:              item.emp_id              || "",
      department:         item.department          || "",
      designation:        item.designation         || "",
      email:              item.email               || "",
      reportingManager:   item.reporting_manager   || "",

      // clear renewal-event-specific fields on new selection
      renewal_required:   "", new_renewal_date: "", new_expiry_date: "",
      renewal_amount:     "", payment_mode:     "", card_holder:     "",
      invoice_ref:        "", proof_link:        "", remarks: "",   email_sent: "No",
    }));
    setErrors({});
  };

  // ── Employee select ───────────────────────────────────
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

  // ── Sync new_expiry_date to form state ────────────────
  useEffect(() => { set("new_expiry_date", newExpiry || ""); }, [newExpiry]); // eslint-disable-line

  // ── Reset renewal fields when "Discontinue" selected ─
  useEffect(() => {
    if (form.renewal_required === "Discontinue") {
      setForm(f => ({
        ...f,
        new_renewal_date: "", frequency: "", new_expiry_date: "",
        renewal_amount: "", payment_mode: "", card_holder: "",
        invoice_ref: "", renewed_by: "", next_due_date: "", proof_link: "",
        remarks: "", email_sent: "No",
      }));
    }
  }, [form.renewal_required]); // eslint-disable-line

  // ── Pre-selected item (when opened from dashboard) ───
  useEffect(() => {
    if (preSelectedItem && items.length > 0) {
      handleItemSelect(preSelectedItem.id);
    }
  }, [preSelectedItem, items]); // eslint-disable-line

  // ── Validation ────────────────────────────────────────
  const validate = () => {
    const e = {};
    if (!form.item_id)          e.item_id          = "Required";
    if (!form.renewal_required) e.renewal_required = "Required";
    if (form.renewal_required === "Renew") {
      if (!form.new_renewal_date) e.new_renewal_date = "Required";
      if (!form.frequency)        e.frequency        = "Required";
      if (!form.new_expiry_date)  e.new_expiry_date  = "Required";
      if (form.frequency === "Other" && !form.customEndDate) e.customEndDate = "Required";
    }
    if (form.renewal_required === "Discontinue" && !form.close_reason?.trim()) {
      e.close_reason = "Please provide a reason for closing";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  // ── Submit ────────────────────────────────────────────
  const handleSave = async () => {
    if (!validate()) { setSaveError("Fill in the fields marked in red."); return; }
    setSaveError("");
    setLoading(true);
    try {
      const res  = await fetch(`${process.env.REACT_APP_API_URL}/api/renewal-events`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(form),
      });
      const data = await res.json();
      if (!data.success) { setSaveError(data.message || "Could not record the event"); return; }
      onSave(data.data);
    } catch (err) {
      setSaveError("Could not save. Check your connection.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // ── Style helpers ─────────────────────────────────────
  const inp = (name, extra = {}) => normInput(!!errors[name], extra);
  const sel = (name) => normSelect(!!errors[name]);
  const readOnly = (extra = {}) => normReadOnly(extra);

  const showRenewalFields = form.renewal_required === "Renew";

  const body = (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

          {/* ══════════════════════════════════════════════
              SECTION 1 — Item Information
          ══════════════════════════════════════════════ */}
          <Section title="Item Information">
                <div className="rw-grid-2" style={grid2}>
                  <Field label="Renewal Event ID (Auto-Generated)">
                    <input value={nextId || "Auto-generated"} readOnly style={readOnly()} />
                  </Field>

                  <Field label="Item Name" error={errors.item_id} required>
                    {items.length > 8 && (
                      <div style={{ marginBottom: 6 }}>
                        <SearchInput value={search} onChange={setSearch} placeholder="Filter items by name, ID, category…" />
                      </div>
                    )}
                    <select value={form.item_id} onChange={e => handleItemSelect(e.target.value)} style={sel("item_id")}>
                      <option value="">{search && visibleItems.length === 0 ? "No items match the filter" : "Choose item name"}</option>
                      {items.filter(i => i.item_id === form.item_id || visibleItems.includes(i)).map(i => (
                        <option key={i.item_id} value={i.item_id}>{i.item_name}</option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Item ID">
                    <input value={form.item_id} readOnly style={readOnly()} placeholder="Auto-filled" />
                  </Field>
                  <Field label="Category / Renewal Type">
                    <input value={form.category} readOnly style={readOnly()} placeholder="Auto-filled" />
                  </Field>
                  <Field label="Subcategory">
                    <input value={form.subcategory} readOnly style={readOnly()} placeholder="Auto-filled" />
                  </Field>
                  <Field label="Previous Renewal Start Date">
                    <input value={form.prev_start_date ? fmtDate(form.prev_start_date) : ""} readOnly style={readOnly()} placeholder="Auto-filled" />
                  </Field>
                  <Field label="Previous Expiry Date">
                    <input value={form.prev_expiry_date ? fmtDate(form.prev_expiry_date) : ""} readOnly style={readOnly({ color: "var(--warning)" })} placeholder="Auto-filled" />
                  </Field>


                  {/* Vendor & Service Link */}
                  <Field label="Vendor">
                    <input value={form.vendor} onChange={e => set("vendor", e.target.value)} style={inp("")} placeholder="e.g. Google LLC" />
                  </Field>
                  <Field label="Service Link">
                    <input type="url" value={form.serviceLink} onChange={e => set("serviceLink", e.target.value)} style={inp("")} placeholder="https://..." />
                  </Field>
                </div>

                {/* Description */}
                <div style={{ marginTop: 16 }}>
                  <Field label="Description & Remarks">
                    <textarea
                      value={form.description || ""}
                      onChange={e => set("description", e.target.value)}
                      rows={2}
                      style={{ ...inp(""), resize: "vertical", minHeight: 60 }}
                      placeholder="Description, remarks, or any notes…"
                    />
                  </Field>
                </div>

                {/* Credentials */}
                  {showRenewalFields && (
                    <div style={{ marginTop: 16, background: "var(--warning-bg)", border: "1px solid var(--warning-border)", borderRadius: 10, padding: 14 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--warning)", marginBottom: 12 }}>
                        Credentials <span style={{ fontSize: 11, fontWeight: 400, color: "var(--warning)" }}>(visible to renewer only)</span>
                      </div>
                      <div className="rw-grid-2" style={grid2}>
                        <Field label="Username">
                          <input value={form.credentialUsername} onChange={e => set("credentialUsername", e.target.value)} style={inp("")} placeholder="admin@example.com" />
                        </Field>
                        <Field label="Password (Confidential)">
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
                              style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", fontSize: 14, color: "var(--ink-muted)" }}
                            >
                              {showPassword ? "Hide" : "Show"}
                            </button>
                          </div>
                        </Field>
                      </div>
                    </div>
                  )}

                  {/* Attachments */}
                  {showRenewalFields && (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink-strong)", marginBottom: 12 }}>Attachments</div>
                      <div className="rw-grid-2" style={grid2}>
                        {[1, 2].map(n => (
                          <Field key={n} label={`Attachment ${n}`}>
                            <input
                              type="url"
                              value={form[`attachment${n}Link`] || ""}
                              onChange={e => set(`attachment${n}Link`, e.target.value)}
                              style={inp("")}
                              placeholder="Paste a Drive / web link"
                            />
                          </Field>
                        ))}
                      </div>
                    </div>
                  )}

                <Field label="Renewal Required?" error={errors.renewal_required} required>
                    <select value={form.renewal_required} onChange={e => set("renewal_required", e.target.value)} style={sel("renewal_required")}>
                      <option value="">Select</option>
                      <option value="Renew">Renew</option>
                      <option value="Discontinue">Discontinue</option>
                    </select>
                  </Field>
              </Section>

        

          {/* ══════════════════════════════════════════════
              SECTION 3 — Renewer Details
          ══════════════════════════════════════════════ */}
          {showRenewalFields && (
            <Section title="Renewer Details">
              <div style={{ marginBottom: 16 }}>
                <Field label="Select Renewer">
                  <EmployeePicker
                    employees={employees}
                    value={selectedRenewer}
                    onChange={handleRenewerSelect}
                    placeholder="Search renewer"
                  />
                </Field>
              </div>
              <div className="rw-grid-3" style={grid3}>
                <Field label="Renewer Name">      <input value={form.renewerName}        readOnly style={readOnly()} /></Field>
                <Field label="Department">        <input value={form.renewerDepartment}  readOnly style={readOnly()} /></Field>
                <Field label="Renewer Email">     <input value={form.renewerEmail}        readOnly style={readOnly()} /></Field>
              </div>
            </Section>
          )}

          {/* ══════════════════════════════════════════════
              SECTION 4 — User Details
          ══════════════════════════════════════════════ */}
          {showRenewalFields && (
            <Section title="User Details">
              <div style={{ marginBottom: 16 }}>
                <Field label="Employee Name">
                  <EmployeePicker
                    employees={employees}
                    value={selectedEmployee}
                    onChange={handleEmployeeSelect}
                    placeholder="Search employee"
                  />
                </Field>
              </div>

              <div className="rw-grid-2" style={grid2}>
                <Field label="Employee ID">         <input value={form.empId}            readOnly style={readOnly()} /></Field>
                <Field label="Department">          <input value={form.department}        readOnly style={readOnly()} /></Field>
                <Field label="Designation">         <input value={form.designation}       readOnly style={readOnly()} /></Field>
                <Field label="Email">               <input value={form.email}             readOnly style={readOnly()} /></Field>
                <Field label="Reporting Manager">   <input value={form.reportingManager}  readOnly style={readOnly()} /></Field>
              </div>

              {/* CC multi-select */}
              <div style={{ marginTop: 16 }}>
                <Field label="CC To (Send Mail)">
                  <EmployeeMultiPicker
                    employees={employees}
                    value={form.ccRecipients}
                    onChange={list => set("ccRecipients", list)}
                    fixed={DEFAULT_CC}
                placeholder="Search and add people to CC"
                  />
                  {form.ccRecipients.length > 0 && (
                    <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 4 }}>{form.ccRecipients.length} person{form.ccRecipients.length > 1 ? "s" : ""} selected</div>
                  )}
                </Field>
              </div>
            </Section>
          )}

          {/* ══════════════════════════════════════════════
              SECTION 5 — New Renewal Details
          ══════════════════════════════════════════════ */}
          {showRenewalFields && (
            <Section title="New Renewal Details">
              <div className="rw-grid-3" style={grid3}>
                <Field label="New Renewal Date" error={errors.new_renewal_date} required>
                  <input type="date" value={form.new_renewal_date} onChange={e => set("new_renewal_date", e.target.value)} style={inp("new_renewal_date")} />
                </Field>

                <Field label="Renewal Frequency" error={errors.frequency} required>
                  <select value={form.frequency} onChange={e => {
                    const freq = e.target.value;
                    const defaultCount = FREQ_COUNT_OPTIONS[freq]?.[0]?.value ?? 1;
                    setForm(f => ({ ...f, frequency: freq, frequencyCount: defaultCount }));
                  }} style={sel("frequency")}>
                    <option value="">Select frequency</option>
                    <option value="Monthly">Monthly</option>
                    <option value="Quarterly">Quarterly</option>
                    <option value="Half Yearly">Half Yearly</option>
                    <option value="Annually">Annually</option>
                    <option value="Other">Other (Custom Date)</option>
                  </select>
                </Field>

                {/* Duration picker — all standard frequencies */}
                {["Monthly", "Quarterly", "Half Yearly", "Annually"].includes(form.frequency) && FREQ_COUNT_OPTIONS[form.frequency] && (
                  <Field label={`Duration (${form.frequency})`}>
                    <select value={form.frequencyCount} onChange={e => set("frequencyCount", +e.target.value)} style={sel("")}>
                      {FREQ_COUNT_OPTIONS[form.frequency].map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </Field>
                )}

                {/* Custom end date */}
                {form.frequency === "Other" && (
                  <Field label="Service End Date" error={errors.customEndDate} required>
                    <input type="date" value={form.customEndDate} onChange={e => set("customEndDate", e.target.value)} style={inp("customEndDate")} />
                  </Field>
                )}

                <Field label="Expiry Date (Auto-Calculated)" error={errors.new_expiry_date}>
                  <input value={newExpiry ? fmtDate(newExpiry) : ""} readOnly style={readOnly({ color: "var(--success)" })} placeholder="Auto-calculated" />
                </Field>

                <Field label="1st Reminder (Days Before)">
                  <input type="number" min="0" value={form.reminder1Days} onChange={e => set("reminder1Days", +e.target.value)} style={inp("")} />
                </Field>
                <Field label="2nd Reminder (Days Before)">
                  <input type="number" min="0" value={form.reminder2Days} onChange={e => set("reminder2Days", +e.target.value)} style={inp("")} />
                </Field>
                <Field label="Final Reminder (Days Before)">
                  <input type="number" min="0" value={form.reminderFinalDays} onChange={e => set("reminderFinalDays", +e.target.value)} style={inp("")} />
                </Field>
              </div>

              {/* Reminder preview */}
              {newExpiry && (
                <ReminderPreview items={[
                      { label: "New End Date",                                 date: newExpiry },
                      { label: `1st (${form.reminder1Days}d before)`,          date: rDate(form.reminder1Days) },
                      { label: `2nd (${form.reminder2Days}d before)`,          date: rDate(form.reminder2Days) },
                      { label: `Final (${form.reminderFinalDays}d before)`,    date: rDate(form.reminderFinalDays) },
                    ].map(({ label, date }) => ({ label, date: date ? fmtDate(date) : "" }))} />
              )}
            </Section>
          )}

          {/* ══════════════════════════════════════════════
              SECTION 6 — Payment & Other Details
          ══════════════════════════════════════════════ */}
          {showRenewalFields && (
            <Section title="Payment & Other Details">
              <div className="rw-grid-2" style={grid2}>
                <Field label="Authority (If Applicable)">
                  <input value={form.authority || ""} onChange={e => set("authority", e.target.value)} style={inp("")} placeholder="" />
                </Field>
                <Field label="Renewal Amount">
                  <input type="number" min="0" step="0.01" value={form.renewal_amount} onChange={e => set("renewal_amount", e.target.value)} style={inp("")} placeholder="0.00" />
                </Field>
                <Field label="Payment Transfer Mode">
                  <select value={form.payment_mode} onChange={e => set("payment_mode", e.target.value)} style={sel("")}>
                    <option value="">Select mode</option>
                    {["Bank Transfer", "Credit Card", "Debit Card", "UPI", "Cheque", "Cash", "Other"].map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Bank / Card Holder">
                  <select value={form.card_holder} onChange={e => set("card_holder", e.target.value)} style={sel("")}>
                    <option value="">Select holder</option>
                    <option value="admin">Admin</option>
                    <option value="accounts">Accounts</option>
                  </select>
                </Field>
                <Field label="Invoice / Ref No">
                  <input value={form.invoice_ref} onChange={e => set("invoice_ref", e.target.value)} style={inp("")} placeholder="INV-XXXX" />
                </Field>
                <Field label="Proof Link">
                  <input type="url" value={form.proof_link} onChange={e => set("proof_link", e.target.value)} style={inp("")} placeholder="https://drive.google.com/..." />
                </Field>
              </div>
            </Section>
          )}

          {/* ══════════════════════════════════════════════
              SECTION 7 — Closure Details
          ══════════════════════════════════════════════ */}
          {form.renewal_required === "Discontinue" && (
            <Section title="Closure Details">
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div className="bo-callout danger" style={{ marginTop: 0 }}>
                  <b>Marked as Closed</b>
                  <div>This item will be recorded as closed and moved to Archive.</div>
                </div>
                <Field label="Reason for Closing" error={errors.close_reason} required>
                  <textarea
                    value={form.close_reason || ""}
                    onChange={e => set("close_reason", e.target.value)}
                    placeholder="e.g. Service discontinued, replaced by another tool, contract ended…"
                    rows={3}
                    style={inp("close_reason", { resize: "vertical" })}
                  />
                </Field>
              </div>
            </Section>
          )}

          {saveError && <div className="bo-err">{saveError}</div>}
          <div className="bo-form-actions" style={{ borderTop: "1px solid var(--divider)", paddingTop: 20 }}>
            <button type="button" className="bo-primary" onClick={handleSave} disabled={loading}>
              {loading ? "Saving…" : form.renewal_required === "Discontinue" ? "Discontinue Item" : "Record Renewal"}
            </button>
            <button type="button" className="bo-secondary" onClick={onCancel}>Cancel</button>
          </div>
        </div>
  );

  if (embedded) return body;

  return (
    <div className="bo" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1300, display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", padding: "24px 16px" }}>
      <div className="bo-sheet" style={{ width: "100%", margin: 0 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
          <h2 className="bo-rec-name" style={{ margin: 0 }}>{preSelectedItem ? preSelectedItem.itemName : "Record Renewal"}</h2>
          <button type="button" className="bo-secondary" onClick={onCancel}>Close</button>
        </div>
        {body}
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────
// Sub-components
// ────────────────────────────────────────────────────────
function Section({ title, children }) {
  return <FormSection title={title}>{children}</FormSection>;
}

function Field({ label, error, required, children }) {
  return <FormField label={label} error={error} required={required}>{children}</FormField>;
}

const grid2 = { gap: 20 }; // columns come from .rw-grid-2 (responsive.css)
const grid3 = { gap: 20 }; // columns come from .rw-grid-3 (responsive.css)

