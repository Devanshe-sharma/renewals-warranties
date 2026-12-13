import React from "react";
import { Autocomplete, Chip, TextField } from "@mui/material";

// Searchable employee pickers for the renewal forms (new / update / edit).
// Employees come from /api/employee (the HR-Forms directory) in the renewal
// field names: _id, Emp_name, Designation, Department, "desig Email Id".
//
// Type to search by name, designation, department or email; click a name —
// or press Enter for the highlighted one — and it's filled into the field.
// Lists are always alphabetical by name.

const nameOf = (e) => String(e?.Emp_name || e?.name || "").trim();
const emailOf = (e) => String(e?.["desig Email Id"] || e?.email || "").trim().toLowerCase();
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), "en", { sensitivity: "base" });

export const sortEmployees = (list = []) => list.filter((e) => nameOf(e)).sort(byName);

// Find the saved person in the list: by id, else by email, else by name
// (renewals saved before the HR-Forms sync carry old ids).
export function findEmployee(employees, { id, email, name } = {}) {
  const n = String(name || "").trim().toLowerCase();
  const m = String(email || "").trim().toLowerCase();
  return (
    (id && employees.find((e) => String(e._id) === String(id))) ||
    (m && employees.find((e) => emailOf(e) === m)) ||
    (n && employees.find((e) => nameOf(e).toLowerCase() === n)) ||
    null
  );
}

const matches = (e, q) =>
  [nameOf(e), e.Designation, e.Department, emailOf(e), e.Emp_id]
    .some((v) => String(v || "").toLowerCase().includes(q));

const filterOptions = (options, { inputValue }) => {
  const q = inputValue.trim().toLowerCase();
  if (!q) return options;
  // Names that start with what was typed come first, then other matches.
  const starts = options.filter((e) => nameOf(e).toLowerCase().startsWith(q));
  const rest = options.filter((e) => !starts.includes(e) && matches(e, q));
  return [...starts, ...rest];
};

const renderOption = (props, e) => (
  <li {...props} key={e._id || emailOf(e) || nameOf(e)}>
    <div>
      <div style={{ fontSize: 14, color: "#111" }}>{nameOf(e)}</div>
      <div style={{ fontSize: 11, color: "#6B7280" }}>
        {[e.Designation, e.Department].filter(Boolean).join(" · ")}
      </div>
    </div>
  </li>
);

const fieldSx = {
  "& .MuiOutlinedInput-root": { borderRadius: "8px", fontSize: 14, background: "#fff" },
  // No browser focus ring on the inner text box — the field's own border shows focus.
  "& .MuiAutocomplete-input, & .MuiAutocomplete-input:focus": { outline: "none", border: 0, boxShadow: "none" },
};

// The renewal forms open in windows stacked at the very top (zIndex
// 2147483647 in dashboard.js); the name list must sit at that level too,
// or it opens hidden behind the window. Being added to the page later,
// it paints above the window at the same level.
export const POPUP_ABOVE_MODALS = { popper: { style: { zIndex: 2147483647 } } };

const common = {
  slotProps: POPUP_ABOVE_MODALS,
  size: "small",
  autoHighlight: true, // Enter picks the highlighted (top) match
  openOnFocus: true,
  filterOptions,
  renderOption,
  getOptionLabel: nameOf,
  noOptionsText: "No employee found",
};

// One person. value: an employee from the list (or null); onChange(emp | null).
export function EmployeePicker({ employees, value, onChange, placeholder = "Search employee", disabled }) {
  return (
    <Autocomplete
      {...common}
      options={sortEmployees(employees)}
      value={value || null}
      onChange={(_, emp) => onChange(emp || null)}
      isOptionEqualToValue={(a, b) => String(a._id) === String(b._id)}
      disabled={disabled}
      renderInput={(params) => (
        <TextField {...params} placeholder={employees.length ? placeholder : "Loading employees..."} sx={fieldSx} />
      )}
    />
  );
}

// Always in the renewal "CC To" field: every renewal email CCs DA Automation
// (backend MAIL.AUTOMATION), so it's shown first and can't be removed.
export const DEFAULT_CC = [{ id: "da.automation", name: "DA Automation", email: "da.automation@briskolive.com" }];

// value with the fixed people first, each email once.
export function withFixedCc(value = [], fixed = DEFAULT_CC) {
  const fixedEmails = fixed.map((c) => c.email.toLowerCase());
  return [...fixed, ...value.filter((c) => !fixedEmails.includes(String(c.email || "").toLowerCase()))];
}

// Several people (CC). value: [{ id, name, email }]; onChange(sameShape[]).
// fixed: people always included, shown as chips without a remove button.
export function EmployeeMultiPicker({ employees, value, onChange, fixed = [], placeholder = "Search and add people" }) {
  const key = (x) => emailOf(x) || String(x.id ?? x._id ?? "");
  const options = sortEmployees(employees);
  const fixedKeys = fixed.map((c) => c.email.toLowerCase());
  const isFixed = (e) => fixedKeys.includes(emailOf(e));
  const all = withFixedCc(value, fixed);
  // Show saved recipients as list entries where we can, so they aren't offered twice.
  const selected = all.map((c) =>
    (isFixed(c) ? null : findEmployee(options, c)) || { _id: c.id, Emp_name: c.name, "desig Email Id": c.email }
  );
  return (
    <Autocomplete
      {...common}
      multiple
      disableCloseOnSelect
      disableClearable={fixed.length > 0}
      options={options}
      value={selected}
      onChange={(_, list) =>
        onChange(withFixedCc(list.map((e) => ({ id: e._id, name: nameOf(e), email: emailOf(e) })), fixed))
      }
      renderValue={(items, getItemProps) =>
        items.map((e, index) => {
          const { key: k, onDelete, ...props } = getItemProps({ index });
          return (
            <Chip
              key={k}
              size="small"
              label={nameOf(e)}
              title={emailOf(e)}
              {...props}
              {...(isFixed(e) ? {} : { onDelete })}
            />
          );
        })
      }
      isOptionEqualToValue={(a, b) => key(a) === key(b)}
      renderInput={(params) => (
        <TextField {...params} placeholder={all.length ? "" : employees.length ? placeholder : "Loading employees..."} sx={fieldSx} />
      )}
    />
  );
}
