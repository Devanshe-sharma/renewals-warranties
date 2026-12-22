import React, { useContext, useEffect, useState } from "react";
import { UserContext } from "../../context/UserContext";
import CcPicker from "./CcPicker";
import { workingHoursBetween } from "./ticketScore";

const API = process.env.REACT_APP_API_URL || "http://localhost:3003";

const PRIORITIES = ["Low", "Medium", "Critical"];

// Earliest plan_date selectable per priority — Critical can be planned for
// today, Medium needs 2+ days out, Low needs 4+ days out. Mirrored
// server-side in backend/routes/ticketRoutes.js since <input min> alone
// can't be trusted.
const MIN_PLAN_DAYS_BY_PRIORITY = { Critical: 0, Medium: 2, Low: 4 };

// Stationery tickets are never escalated for short notice (mirrors
// NO_ESCALATION_CATEGORIES in backend/routes/ticketRoutes.js).
const CATEGORIES = ["General", "Stationery"];
const NO_ESCALATION_CATEGORIES = ["Stationery"];

const toISODate = (d) => d.toISOString().split("T")[0];

const minPlanDate = (priority) => {
  const d = new Date();
  d.setDate(d.getDate() + (MIN_PLAN_DAYS_BY_PRIORITY[priority] ?? 0));
  return toISODate(d);
};

// A plan date/time closer than this when the ticket is raised gets the
// raiser escalated on the HR-Forms dashboard. Mirrors
// ESCALATION_NOTICE_HOURS in backend/routes/ticketRoutes.js.
const ESCALATION_NOTICE_HOURS = 24;

// Plan date + time as an instant in the browser's local time zone.
const planInstant = (date, time) => (date && time ? new Date(`${date}T${time}`) : null);

const BLANK = { title: "", description: "", priority: "Medium", category: "General", attachment_link: "", plan_date: "", plan_time: "" };

export default function RaiseTicketForm({ onSave, onCancel }) {
  const { token } = useContext(UserContext);
  const [form, setForm] = useState(BLANK);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [cc, setCc] = useState([]);

  // The admin's week-offs / holidays / leave (HR-Forms) — don't count towards
  // the 24 hours of notice. Same rule the server applies on submit.
  const [offDays, setOffDaysState] = useState(() => new Set());
  useEffect(() => {
    fetch(`${API}/api/tickets/calendar`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => d.success && setOffDaysState(new Set(d.offDays || [])))
      .catch(() => {});
  }, [token]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const setPriority = (priority) => {
    setForm((f) => {
      const min = minPlanDate(priority);
      // Bump an already-picked date up if it's no longer early enough
      // for the new priority, rather than silently submitting anyway.
      const plan_date = f.plan_date && f.plan_date < min ? min : f.plan_date;
      return { ...f, priority, plan_date };
    });
  };

  const handleFileChange = async (e) => {
    const selected = e.target.files[0];
    if (!selected) return;

    setUploading(true);
    setError("");

    try {
      const body = new FormData();
      body.append("file", selected);

      const res = await fetch(`${API}/api/uploads`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });

      const data = await res.json();

      if (data.success) {
        setFile({ name: data.name, url: data.url });
      } else {
        setError(data.message || "File upload failed");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async () => {
    if (!form.title.trim() || !form.description.trim()) {
      setError("Title and description are required");
      return;
    }

    if (!form.plan_date || !form.plan_time) {
      setError("Please pick the date and time by when you need action");
      return;
    }

    if (form.plan_date < minPlanDate(form.priority)) {
      setError(`For ${form.priority} priority, Action Needed By can't be earlier than ${minPlanDate(form.priority)}`);
      return;
    }

    const planAt = planInstant(form.plan_date, form.plan_time);
    if (planAt <= new Date()) {
      setError("The Action Needed By date and time must be in the future");
      return;
    }

    setSaving(true);
    setError("");

    try {
      const res = await fetch(`${API}/api/tickets`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...form,
          plan_date: planAt.toISOString(),
          plan_time: form.plan_time,
          cc: cc.map((c) => c.email),
          attachment_file_url: file ? file.url : "",
          attachment_file_name: file ? file.name : "",
        }),
      });

      const data = await res.json();

      if (data.success) {
        onSave && onSave(data.data);
      } else {
        setError(data.message || "Failed to raise ticket");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: "clamp(16px, 5vw, 28px)" }}>
      <h2 style={titleStyle}>Raise Ticket</h2>
      <p style={subtitleStyle}>Submit a new support ticket</p>

      <div style={card}>
          <label style={labelStyle}>Raised To</label>
          <input
            type="text"
            value="Admin (admin@briskolive.com)"
            disabled
            style={{ ...inputStyle, background: "#F3F4F6", color: "#6B7280" }}
          />

          <label style={labelStyle}>Title</label>
          <input
            type="text"
            placeholder="Short summary of the issue"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            style={inputStyle}
          />

          <label style={labelStyle}>Description</label>
          <textarea
            placeholder="Describe the issue in detail..."
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            rows={5}
            style={{ ...inputStyle, resize: "vertical" }}
          />

          <label style={labelStyle}>Category</label>
          <select
            value={form.category}
            onChange={(e) => set("category", e.target.value)}
            style={inputStyle}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          {form.category === "Stationery" && (
            <span style={hintStyle}>
              Stationery tickets can be raised as Critical at any time. No escalation is raised.
            </span>
          )}

          <label style={labelStyle}>Priority</label>
          <select
            value={form.priority}
            onChange={(e) => setPriority(e.target.value)}
            style={inputStyle}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <label style={labelStyle}>Action Needed By (date &amp; time) <span style={{ color: "#DC2626" }}>*</span></label>
          <div className="rw-row">
            <input
              type="date"
              value={form.plan_date}
              min={minPlanDate(form.priority)}
              onChange={(e) => set("plan_date", e.target.value)}
              style={inputStyle}
            />
            <input
              type="time"
              value={form.plan_time}
              onChange={(e) => set("plan_time", e.target.value)}
              style={{ ...inputStyle, maxWidth: 180 }}
            />
          </div>
          <span style={hintStyle}>
            When do you need this done? {form.priority === "Critical"
              ? "Critical tickets can be for today."
              : `${form.priority} priority needs at least ${MIN_PLAN_DAYS_BY_PRIORITY[form.priority]} days' notice.`}
            {" "}The ticket is scored against this time, and it can't be changed once submitted.
          </span>
          {(() => {
            const planAt = planInstant(form.plan_date, form.plan_time);
            const now = new Date();
            const hoursLeft = planAt && planAt > now ? workingHoursBetween(now, planAt, offDays) : null;
            return !NO_ESCALATION_CATEGORIES.includes(form.category) &&
              hoursLeft !== null && hoursLeft < ESCALATION_NOTICE_HOURS ? (
              <div style={escalationWarning} role="alert">
                ⚠️ This Action Needed By time is less than {ESCALATION_NOTICE_HOURS} working hours away
                (week-offs, holidays and the admin's leave days don't count). If you submit,
                an escalation will be raised against you with HR.
              </div>
            ) : null;
          })()}

          <label style={labelStyle}>Attachment Link (optional)</label>
          <input
            type="text"
            placeholder="Paste a link (Drive, SharePoint, etc.)"
            value={form.attachment_link}
            onChange={(e) => set("attachment_link", e.target.value)}
            style={inputStyle}
          />

          <label style={labelStyle}>Or Upload a File (optional)</label>
          <input type="file" onChange={handleFileChange} disabled={uploading} style={{ marginTop: 4, maxWidth: "100%" }} />
          {uploading && <span style={hintStyle}>Uploading...</span>}
          {file && !uploading && (
            <span style={hintStyle}>
              Attached: {file.name}{" "}
              <button style={removeFileBtn} onClick={() => setFile(null)}>Remove</button>
            </span>
          )}

          <CcPicker value={cc} onChange={setCc} />

          {error && <div style={errorStyle}>{error}</div>}

          <div className="rw-row" style={{ marginTop: 20 }}>
            <button style={saveBtn} onClick={handleSubmit} disabled={saving}>
              {saving ? "Submitting..." : "Submit Ticket"}
            </button>
            <button style={cancelBtn} onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
    </div>
  );
}

const titleStyle = {
  margin: 0,
  fontSize: 20,
  fontWeight: 700,
  color: "#111827",
};

const subtitleStyle = {
  margin: "4px 0 18px",
  fontSize: 13,
  color: "#6B7280",
};

const card = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

const labelStyle = {
  fontSize: 13,
  fontWeight: 600,
  color: "#374151",
  marginTop: 10,
};

const inputStyle = {
  padding: "10px 14px",
  border: "1px solid #D1D5DB",
  borderRadius: 8,
  fontSize: 14,
  outline: "none",
  fontFamily: "inherit",
  width: "100%",
  boxSizing: "border-box",
};

const hintStyle = {
  fontSize: 13,
  color: "#4B5563",
  marginTop: 4,
};

const escalationWarning = {
  fontSize: 13,
  fontWeight: 600,
  color: "#B91C1C",
  background: "#FEF2F2",
  border: "1px solid #FCA5A5",
  borderRadius: 8,
  padding: "10px 12px",
  marginTop: 6,
};

const removeFileBtn = {
  border: "none",
  background: "none",
  color: "#DC2626",
  cursor: "pointer",
  fontSize: 12,
  textDecoration: "underline",
};

const errorStyle = {
  color: "#DC2626",
  fontSize: 13,
  marginTop: 10,
};

const saveBtn = {
  padding: "10px 20px",
  border: "none",
  borderRadius: 8,
  background: "#1976d2",
  color: "#fff",
  fontWeight: 600,
  cursor: "pointer",
};

const cancelBtn = {
  padding: "10px 20px",
  border: "1px solid #E5E7EB",
  borderRadius: 8,
  background: "#fff",
  cursor: "pointer",
};
