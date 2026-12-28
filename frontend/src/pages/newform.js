import React, { useState, useEffect } from "react";
import { EmployeePicker, EmployeeMultiPicker, findEmployee, DEFAULT_CC } from "../components/EmployeePicker";
import { normInput, normSelect, normReadOnly, FormSection, FormField, ReminderPreview } from "../bo/formKit";

const FREQ_MONTHS = { Monthly: 1, Quarterly: 3, "Half Yearly": 6, Annually: 12 };
const DEFAULT_REMIND = {
  Annually:      { r1: 30, r2: 10, rf: 1 },
  "Half Yearly": { r1: 30, r2: 10, rf: 1 },
  Quarterly:     { r1: 10, r2:  5, rf: 1 },
  Monthly:       { r1: 10, r2:  5, rf: 1 },
};


const BLANK = {
  itemName: "", category: "", subcategory: "", description: "",
  vendor: "", 
  serviceLink: "",
  credentialUsername: "", credentialPassword: "",
  attachment1Link: "", attachment2Link: "",
  renewerName: "", renewerDepartment: "", renewerEmail: "",
  selectedRenewerId: "",
  selectedEmployeeId: "",
  empName: "", empId: "", department: "", designation: "",
  email: "", reportingManager: "",
  ccRecipients: DEFAULT_CC, // DA Automation is on every renewal mail
  startDate: "", frequency: "", frequencyCount: 1, customEndDate: "",
  reminder1Days: 30, reminder2Days: 10, reminderFinalDays: 1,
  userPerson: "", userDepartment: "",
};

const addDays   = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const addMonths = (d, n) => { const r = new Date(d); r.setMonth(r.getMonth() + n); return r; };
const fmtISO    = (d)    => d ? new Date(d).toISOString().split("T")[0] : "";
const fmtDate   = (d)    => d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";


// frequency count options
const FREQ_COUNT_OPTIONS = {
  Monthly:      Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1} Month${i > 0 ? "s" : ""}`, value: i + 1 })),
  Quarterly:    Array.from({ length: 4  }, (_, i) => ({ label: `${i + 1} Quarter${i > 0 ? "s" : ""}`, value: (i + 1) * 3 })),
  "Half Yearly":Array.from({ length: 4  }, (_, i) => ({ label: `${i + 1} Half Year${i > 0 ? "s" : ""}`, value: (i + 1) * 6 })),
  Annually:     Array.from({ length: 5  }, (_, i) => ({ label: `${i + 1} Year${i > 0 ? "s" : ""}`, value: (i + 1) * 12 })),
};

// Rendered inside the Renewal Items page (/?new=1), on the record sheet.
export default function NewForm({ onSave, onCancel }) {
  const [form,         setForm]         = useState(BLANK);
  const [errors,       setErrors]       = useState({});
  const [words,        setWords]        = useState(0);
  const [categories,   setCategories]   = useState([]);
  const [employees,    setEmployees]    = useState([]);
  const [nextItemId,   setNextItemId]   = useState("RW-0001");
  const [saving,       setSaving]       = useState(false);
  const [saveError,    setSaveError]    = useState("");

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // ── Fetch next item ID ────────────────────────────────
  useEffect(() => {
    fetch(`${process.env.REACT_APP_API_URL}/api/renewals`)
      .then(r => r.json())
      .then(data => {
        if (data.success && data.data) {
          const existingIds = data.data
            .map(item => { const m = (item.item_id || "").match(/RW[-\s]*(\d+)/i); return m ? parseInt(m[1]) : 0; })
            .filter(id => id > 0);
          const maxId = existingIds.length > 0 ? Math.max(...existingIds) : 0;
          setNextItemId(`RW-${String(maxId + 1).padStart(4, "0")}`);
        }
      })
      .catch(() => setNextItemId("RW—"));
  }, []);

  // ── Fetch categories ──────────────────────────────────
  useEffect(() => {
    fetch(`${process.env.REACT_APP_API_URL}/api/categories`)
      .then(r => r.json())
      .then(res => {
        const d = res.data || res || [];
        setCategories(d.map(c => ({ id: c._id, name: c.name, subcategories: (c.subcategories || []).map(s => ({ id: s._id, name: s.name })) })));
      })
      .catch(err => console.error("Category fetch error:", err));
  }, []);

  // ── Fetch employees ───────────────────────────────────
  useEffect(() => {
    fetch(`${process.env.REACT_APP_API_URL}/api/employee`)
      .then(r => r.json())
      .then(data => {
        // HR-Forms directory, alphabetical (see backend/routes/employeeRoutes.js).
        setEmployees(Array.isArray(data) ? data : []);
      })
      .catch(err => console.error("Employee fetch error:", err));
  }, []);

  // ── Derived ───────────────────────────────────────────
  const selectedCategory = categories.find(c => c.name === form.category);
  const subcats = selectedCategory?.subcategories || [];

  // compute endDate based on frequency + count or custom
  const endDate = (() => {
    if (form.frequency === "Other") return form.customEndDate || "";
    if (!form.startDate || !form.frequency) return "";
    const months = form.frequencyCount || FREQ_MONTHS[form.frequency] || 12;
    return fmtISO(addMonths(new Date(form.startDate), months));
  })();

  const rDate = (days) => endDate ? fmtISO(addDays(new Date(endDate), -days)) : "";

  // ── Side effects ──────────────────────────────────────
  useEffect(() => {
    setWords((form.description || "").trim().split(/\s+/).filter(Boolean).length);
  }, [form.description]);

  useEffect(() => {
    set("subcategory", "");
    if (form.category !== "Warranty") { set("userPerson", ""); set("userDepartment", ""); }
  }, [form.category]); // eslint-disable-line

  useEffect(() => {
    if (form.frequency && DEFAULT_REMIND[form.frequency]) {
      const d = DEFAULT_REMIND[form.frequency];
      // For Monthly/Annually, frequencyCount stores actual months (e.g. 12 = 1 Year).
      // Default to the first option (1 Month / 1 Year) instead of a bare "1".
      const defaultCount = FREQ_COUNT_OPTIONS[form.frequency]
        ? FREQ_COUNT_OPTIONS[form.frequency][0].value
        : 1;
      setForm(f => ({ ...f, reminder1Days: d.r1, reminder2Days: d.r2, reminderFinalDays: d.rf, frequencyCount: defaultCount }));
    }
  }, [form.frequency]);


  // ── Employee select (emp from the picker, or null when cleared) ──
  const handleEmployeeSelect = (emp) => {
    if (!emp) {
      setForm(f => ({ ...f, selectedEmployeeId: "", empName: "", empId: "", department: "", designation: "", email: "", reportingManager: "" }));
      return;
    }
    setForm(f => ({
      ...f,
      selectedEmployeeId: emp._id,
      empName:          emp.Emp_name            || "",
      empId:            String(emp.Emp_id ?? ""),
      department:       emp.Department           || "",
      designation:      emp.Designation          || "",
      email:            emp["desig Email Id"]    || "",
      reportingManager: emp["Reporting Manager"] || "",
    }));
  };

  const handleRenewerSelect = (emp) => {
  if (!emp) {
    setForm(f => ({ ...f, selectedRenewerId: "", renewerName: "", renewerDepartment: "", renewerEmail: "" }));
    return;
  }
  setForm(f => ({
    ...f,
    selectedRenewerId: emp._id,
    renewerName:       emp.Emp_name                                  || "",
    renewerDepartment: emp.Department                                 || "",
    renewerEmail:      emp["desig Email Id"] || emp["Dept Group Email"] || "",
  }));
};

  // The saved people, found in the (alphabetical) HR-Forms list.
  const selectedRenewer  = findEmployee(employees, { id: form.selectedRenewerId,  email: form.renewerEmail, name: form.renewerName });
  const selectedEmployee = findEmployee(employees, { id: form.selectedEmployeeId, email: form.email,        name: form.empName });
  const selectedUser     = findEmployee(employees, { name: form.userPerson });

  // ── Validation ────────────────────────────────────────
  const validate = () => {
    const e = {};
    if (!form.itemName.trim()) e.itemName  = "Required";
    if (!form.category)        e.category  = "Required";
    if (!form.startDate)       e.startDate = "Required";
    if (!form.frequency)       e.frequency = "Required";
    if (form.frequency === "Other" && !form.customEndDate) e.customEndDate = "Required";
    if (words > 150)           e.description = "Max 150 words";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSave = async () => {
  if (!validate()) { setSaveError("Fill in the fields marked in red."); return; }
  setSaveError("");
  setSaving(true);
  try {
    const res = await fetch(`${process.env.REACT_APP_API_URL}/api/renewals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, endDate }),
    });
    const data = await res.json();
    if (data.success) {
      onSave(data.data);
    } else {
      setSaveError(data.message || "Could not create the item");
    }
  } catch (err) {
    setSaveError("Could not save. Check your connection.");
    console.error(err);
  } finally {
    setSaving(false);
  }
};

  // ── Styles ────────────────────────────────────────────
  const inp = (name, extra = {}) => normInput(!!errors[name], extra);
  const sel = (name) => normSelect(!!errors[name]);
  const readOnly = (extra = {}) => normReadOnly(extra);

  return (
    <div>

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

        {/* ── Item Details ── */}
        <Section title="Item Details" >
          <div className="rw-grid-2" style={grid2}>
            <Field label="Item ID">
              <input value={nextItemId} readOnly style={readOnly()} />
            </Field>
            <Field label="Category" error={errors.category} required>
              <select value={form.category} onChange={e => set("category", e.target.value)} style={sel("category")}>
                <option value="">Choose category</option>
                {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </Field>
          </div>

          {subcats.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Field label="Subcategory">
                <select value={form.subcategory} onChange={e => set("subcategory", e.target.value)} style={sel("")}>
                  <option value="">Choose subcategory</option>
                  {subcats.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                </select>
              </Field>
            </div>
          )}

          <div className="rw-grid-2" style={{ ...grid2, marginTop: 16 }}>
            <Field label="Item Name" error={errors.itemName} required>
              <input value={form.itemName} onChange={e => set("itemName", e.target.value)} style={inp("itemName")} placeholder="e.g. Google Workspace Annual" />
            </Field>
            <Field label="Vendor">
              <input value={form.vendor} onChange={e => set("vendor", e.target.value)} style={inp("")} placeholder="e.g. Google LLC" />
            </Field>
            
            <Field label="Service Link">
              <input type="url" value={form.serviceLink} onChange={e => set("serviceLink", e.target.value)} style={inp("")} placeholder="https://..." />
            </Field>
          </div>

          <div style={{ marginTop: 16 }}>
            <Field label="Description & Remarks" error={errors.description}>
              <textarea value={form.description} onChange={e => set("description", e.target.value)}
                style={{ ...inp("description"), resize: "vertical", minHeight: 80 }}
                placeholder="Description, remarks, or any notes (max 150 words)" />
              <div style={{ fontSize: 11, color: words > 150 ? "var(--danger)" : "var(--ink-subtle)", textAlign: "right", marginTop: 2 }}>{words} / 150 words</div>
            </Field>
          </div>

          {/* Credentials */}
          <div style={{ marginTop: 16, background: "var(--warning-bg)", border: "1px solid var(--warning-border)", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--warning)", marginBottom: 12 }}>Credentials <span style={{ fontSize: 11, fontWeight: 400, color: "var(--warning)" }}>(visible to renewer only)</span></div>
            <div className="rw-grid-2" style={grid2}>
              <Field label="Username">
                <input value={form.credentialUsername} onChange={e => set("credentialUsername", e.target.value)} style={inp("")} placeholder="admin@example.com" />
              </Field>
              <Field label="Password (Confidential)">
                <input
                  type="password"
                  value={form.credentialPassword}
                  onChange={e => set("credentialPassword", e.target.value)}
                  style={inp("")}
                  placeholder="••••••••"
                  autoComplete="new-password"
                />
              </Field>
            </div>
          </div>

          {/* Attachments inside Item Details */}
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink-strong)", marginBottom: 12 }}>Attachments (optional)</div>
            {[1, 2].map(n => (
              <div key={n} style={{ marginBottom: n === 1 ? 12 : 0 }}>
                <Field label={`Attachment ${n}`}>
                  <input type="url" value={form[`attachment${n}Link`]}
                    onChange={e => set(`attachment${n}Link`, e.target.value)}
                    style={inp("")} placeholder="Paste a Drive / web link" />
                </Field>
              </div>
            ))}
          </div>
        </Section>

        {/* ── Renewer Details ── */}
        {/* ── Renewer Details ── */}
      <Section title="Renewer Details" >
        <div style={{ marginBottom: 16 }}>
          <Field label="Select Renewer" required>
            <EmployeePicker
              employees={employees}
              value={selectedRenewer}
              onChange={handleRenewerSelect}
              placeholder="Search renewer"
            />
          </Field>
        </div>

        <div className="rw-grid-3" style={grid3}>
          <Field label="Renewer Name">
            <input value={form.renewerName} readOnly style={readOnly()} />
          </Field>
          <Field label="Renewer Department">
            <input value={form.renewerDepartment} readOnly style={readOnly()} />
          </Field>
          <Field label="Renewer Email">
            <input value={form.renewerEmail} readOnly style={readOnly()} />
          </Field>
        </div>
      </Section>

        {/* ── User Details ── */}
        <Section title="User Details" >
          <div style={{ marginBottom: 16 }}>
            <Field label="Employee" required>
              <EmployeePicker
                employees={employees}
                value={selectedEmployee}
                onChange={handleEmployeeSelect}
                placeholder="Search employee"
              />
            </Field>
          </div>

          <div className="rw-grid-2" style={grid2}>
            <Field label="Employee ID"><input value={form.empId} readOnly style={readOnly()} /></Field>
            <Field label="Department"><input value={form.department} readOnly style={readOnly()} /></Field>
            <Field label="Designation"><input value={form.designation} readOnly style={readOnly()} /></Field>
            <Field label="Email"><input value={form.email} readOnly style={readOnly()} /></Field>
            <Field label="Reporting Manager"><input value={form.reportingManager} readOnly style={readOnly()} /></Field>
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

          {form.category === "Warranty" && (
            <div className="rw-grid-2" style={{ ...grid2, marginTop: 16 }}>
              <Field label="Assigned User">
                <EmployeePicker
                  employees={employees}
                  value={selectedUser}
                  onChange={emp => setForm(f => ({ ...f, userPerson: emp?.Emp_name || "", userDepartment: emp?.Department || "" }))}
                  placeholder="Search user"
                />
              </Field>
              <Field label="User Department"><input value={form.userDepartment} readOnly style={readOnly()} /></Field>
            </div>
          )}
        </Section>

        {/* ── Reminders ── */}
        <Section title="Reminders" >
          <div className="rw-grid-3" style={grid3}>
            <Field label="Service Start Date" error={errors.startDate} required>
              <input type="date" value={form.startDate} onChange={e => set("startDate", e.target.value)} style={inp("startDate")} />
            </Field>

            <Field label="Renewal Frequency" error={errors.frequency} required>
              <select value={form.frequency} onChange={e => set("frequency", e.target.value)} style={sel("frequency")}>
                <option value="">Select frequency</option>
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Half Yearly">Half Yearly</option>
                <option value="Annually">Annually</option>
                <option value="Other">Other (Custom Date)</option>
              </select>
            </Field>

            
            {/* Count dropdown only for Monthly and Annually */}
              {["Monthly", "Annually"].includes(form.frequency) &&
                FREQ_COUNT_OPTIONS[form.frequency] && (
                  <Field label={`Duration (${form.frequency})`}>
                    <select
                      value={form.frequencyCount}
                      onChange={e => set("frequencyCount", +e.target.value)}
                      style={sel("")}
                    >
                      {FREQ_COUNT_OPTIONS[form.frequency].map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </Field>
              )}

            {/* Custom end date for Other */}
            {form.frequency === "Other" && (
              <Field label="Service End Date" error={errors.customEndDate} required>
                <input type="date" value={form.customEndDate} onChange={e => set("customEndDate", e.target.value)} style={inp("customEndDate")} />
              </Field>
            )}

            <Field label="End Date (Auto-Calculated)">
              <input value={endDate ? fmtDate(endDate) : ""} readOnly style={readOnly({ color: "var(--success)" })} placeholder="Set start date & frequency" />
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

          {endDate && (
            <ReminderPreview items={[
                  { label: "End Date",                          date: endDate },
                  { label: `1st (${form.reminder1Days}d before)`,  date: rDate(form.reminder1Days) },
                  { label: `2nd (${form.reminder2Days}d before)`,  date: rDate(form.reminder2Days) },
                  { label: `Final (${form.reminderFinalDays}d)`,   date: rDate(form.reminderFinalDays) },
                ].map(({ label, date }) => ({ label, date: date ? fmtDate(date) : "" }))} />
          )}
        </Section>

        {/* ── Submit ── */}
        {saveError && <div className="bo-err">{saveError}</div>}
        <div className="bo-form-actions" style={{ borderTop: "1px solid var(--divider)", paddingTop: 20 }}>
          <button type="button" className="bo-primary" onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Create Renewal Item"}
          </button>
          <button type="button" className="bo-secondary" onClick={onCancel}>Cancel</button>
        </div>

      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────
function Section({ title, children }) {
  return <FormSection title={title}>{children}</FormSection>;
}

function Field({ label, error, required, children }) {
  return <FormField label={label} error={error} required={required}>{children}</FormField>;
}

const grid2 = { gap: 16 }; // columns come from .rw-grid-2 (responsive.css)
const grid3 = { gap: 16 }; // columns come from .rw-grid-3 (responsive.css)

