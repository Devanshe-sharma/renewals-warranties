import React, { useContext, useEffect, useState } from "react";
import { Autocomplete, TextField } from "@mui/material";
import { UserContext } from "../../context/UserContext";
import { POPUP_ABOVE_MODALS } from "../../components/EmployeePicker";

const API = process.env.REACT_APP_API_URL || "http://localhost:3003";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Shared "Keep in CC" control: a searchable HR-Forms employee list
// (alphabetical; type, then click a name or press Enter to add it) (with a
// manual-email fallback if that lookup fails) plus removable chips. Used by
// both RaiseTicketForm (cc at creation) and TicketsPage's close-ticket
// modal (cc added on closing).
export default function CcPicker({ value, onChange, label = "Keep in CC (optional)", hint = "They'll be CC'd on all emails for this ticket." }) {
  const { token } = useContext(UserContext);
  const [employees, setEmployees] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [employeesError, setEmployeesError] = useState("");
  const [manualCc, setManualCc] = useState("");
  const [manualError, setManualError] = useState("");

  useEffect(() => {
    let cancelled = false;

    fetch(`${API}/api/tickets/employees`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setGroups(data.groups || []);
        if (data.success) {
          setEmployees(data.data);
        } else {
          setEmployeesError(data.message || "Could not load employee list");
        }
      })
      .catch(() => {
        if (!cancelled) setEmployeesError("Could not load employee list");
      })
      .finally(() => {
        if (!cancelled) setLoadingEmployees(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const notPicked = (e) => !value.some((c) => c.email === e.email);
  const availableEmployees = employees.filter(notPicked);
  const availableGroups = groups.filter(notPicked);

  const addCc = (emp) => {
    if (!emp) return;
    onChange(value.some((c) => c.email === emp.email) ? value : [...value, emp]);
  };
  // Groups first, then employees A–Z (the server sends them sorted).
  const options = [
    ...availableGroups.map((g) => ({ ...g, kind: "Group emails" })),
    ...availableEmployees.map((e) => ({ ...e, kind: "Employees" })),
  ];
  const filterOptions = (list, { inputValue }) => {
    const q = inputValue.trim().toLowerCase();
    if (!q) return list;
    const hit = (o) => [o.name, o.email, o.designation].some((v) => String(v || "").toLowerCase().includes(q));
    const starts = list.filter((o) => o.name.toLowerCase().startsWith(q));
    return [...starts, ...list.filter((o) => !starts.includes(o) && hit(o))];
  };

  const removeCc = (email) => {
    onChange(value.filter((c) => c.email !== email));
  };

  const addManualCc = () => {
    const email = manualCc.trim().toLowerCase();
    if (!email) return;
    if (!EMAIL_RE.test(email)) {
      setManualError("Enter a valid CC email address");
      return;
    }
    onChange(value.some((c) => c.email === email) ? value : [...value, { name: email, email }]);
    setManualCc("");
    setManualError("");
  };

  return (
    <>
      <label style={labelStyle}>{label}</label>
      {value.length > 0 && (
        <div style={ccChipsWrap}>
          {value.map((c) => (
            <span key={c.email} style={ccChip}>
              {c.name || c.email}
              <button type="button" style={ccChipRemove} onClick={() => removeCc(c.email)}>×</button>
            </span>
          ))}
        </div>
      )}
      <Autocomplete
        size="small"
        slotProps={POPUP_ABOVE_MODALS}
        autoHighlight
        openOnFocus
        clearOnBlur
        blurOnSelect
        options={options}
        groupBy={(o) => o.kind}
        value={null}
        onChange={(_, o) => addCc(o && { name: o.name, email: o.email, ...(o.group ? { group: true } : {}) })}
        filterOptions={filterOptions}
        getOptionLabel={(o) => o.name}
        isOptionEqualToValue={(a, b) => a.email === b.email}
        loading={loadingEmployees}
        noOptionsText="No one found — type their email below"
        renderOption={(props, o) => (
          <li {...props} key={o.email}>
            <div>
              <div style={{ fontSize: 14 }}>{o.name}</div>
              <div style={{ fontSize: 11, color: "#6B7280" }}>{[o.designation, o.email].filter(Boolean).join(" · ")}</div>
            </div>
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={loadingEmployees ? "Loading employees..." : "Search a name or group to add to CC"}
            sx={{ "& .MuiOutlinedInput-root": { borderRadius: "8px", fontSize: 14, background: "#fff" }, "& .MuiAutocomplete-input, & .MuiAutocomplete-input:focus": { outline: "none", border: 0, boxShadow: "none" } }}
          />
        )}
      />

      {employeesError && (
        <span style={{ ...hintStyle, color: "#DC2626" }}>
          {employeesError} — you can still add someone by email.
        </span>
      )}
      {/* Always available, for any group or address not in the list. */}
      <div className="rw-row" style={{ gap: 8, marginTop: 6 }}>
        <input
          type="text"
          placeholder="Or type any email, e.g. a group: team@briskolive.com"
          value={manualCc}
          onChange={(e) => setManualCc(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addManualCc(); } }}
          style={{ ...inputStyle, flex: 1 }}
        />
        <button type="button" style={cancelBtn} onClick={addManualCc}>Add</button>
      </div>

      {manualError && <span style={{ ...hintStyle, color: "#DC2626" }}>{manualError}</span>}

      {hint && <span style={hintStyle}>{hint}</span>}
    </>
  );
}

const labelStyle = {
  fontSize: 13,
  fontWeight: 600,
  color: "#374151",
  marginTop: 10,
  display: "block",
};

const ccChipsWrap = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  marginTop: 2,
};

const ccChip = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "4px 6px 4px 10px",
  borderRadius: 999,
  background: "#EFF6FF",
  color: "#1E40AF",
  fontSize: 12,
  fontWeight: 600,
};

const ccChipRemove = {
  border: "none",
  background: "none",
  color: "#1E40AF",
  cursor: "pointer",
  fontSize: 14,
  lineHeight: 1,
  padding: 2,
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
  marginTop: 4,
};

const hintStyle = {
  fontSize: 13,
  color: "#4B5563",
  marginTop: 4,
  display: "block",
};

const cancelBtn = {
  padding: "10px 20px",
  border: "1px solid #E5E7EB",
  borderRadius: 8,
  background: "#fff",
  cursor: "pointer",
};
