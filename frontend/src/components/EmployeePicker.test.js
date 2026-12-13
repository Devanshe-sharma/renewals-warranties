import React, { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EmployeePicker, EmployeeMultiPicker, findEmployee, DEFAULT_CC, withFixedCc } from "./EmployeePicker";

const employees = [
  { _id: "BO-3", Emp_name: "Vipul Sharma", Designation: "Manager", Department: "Sales", "desig Email Id": "vipul@x.com" },
  { _id: "BO-1", Emp_name: "adesh Kumar", Designation: "Production Head", Department: "Production", "desig Email Id": "adesh@x.com" },
  { _id: "BO-2", Emp_name: "Ranjeet Singh", Designation: "Manager Admin", Department: "Admin", "desig Email Id": "ranjeet@x.com" },
];

function Single() {
  const [emp, setEmp] = useState(null);
  return (
    <>
      <EmployeePicker employees={employees} value={emp} onChange={setEmp} />
      <div data-testid="picked">{emp?.Emp_name || ""}</div>
    </>
  );
}

function Multi() {
  const [cc, setCc] = useState([]);
  return (
    <>
      <EmployeeMultiPicker employees={employees} value={cc} onChange={setCc} />
      <div data-testid="cc">{cc.map((c) => c.email).join(",")}</div>
    </>
  );
}

const names = () => screen.getAllByRole("option").map((o) => o.textContent);

test("list is alphabetical, ignoring case", () => {
  render(<Single />);
  fireEvent.mouseDown(screen.getByRole("combobox"));
  const order = ["adesh Kumar", "Ranjeet Singh", "Vipul Sharma"];
  names().forEach((text, i) => expect(text.startsWith(order[i])).toBe(true));
  expect(names().length).toBe(3);
});

test("search then click fills the field", () => {
  render(<Single />);
  const input = screen.getByRole("combobox");
  userEvent.type(input, "ranj");
  userEvent.click(screen.getByRole("option", { name: /Ranjeet Singh/ }));
  expect(input.value).toBe("Ranjeet Singh");
  expect(screen.getByTestId("picked").textContent).toBe("Ranjeet Singh");
});

test("search then Enter picks the top match and fills the field", () => {
  render(<Single />);
  const input = screen.getByRole("combobox");
  userEvent.type(input, "vip");
  userEvent.type(input, "{enter}");
  expect(input.value).toBe("Vipul Sharma");
  expect(screen.getByTestId("picked").textContent).toBe("Vipul Sharma");
});

test("search by designation works too", () => {
  render(<Single />);
  userEvent.type(screen.getByRole("combobox"), "production");
  expect(names().length).toBe(1);
});

test("CC: search, click and Enter add people as chips", () => {
  render(<Multi />);
  const input = screen.getByRole("combobox");
  userEvent.type(input, "ade");
  userEvent.click(screen.getByRole("option", { name: /adesh Kumar/ }));
  userEvent.type(input, "ranj");
  userEvent.type(input, "{enter}");
  expect(screen.getByTestId("cc").textContent).toBe("adesh@x.com,ranjeet@x.com");
  const chips = document.querySelectorAll(".MuiChip-label");
  expect([...chips].map((c) => c.textContent)).toEqual(["adesh Kumar", "Ranjeet Singh"]);
});

test("saved renewals with old ids are found by email or name", () => {
  expect(findEmployee(employees, { id: "old-mongo-id", email: "RANJEET@x.com" })._id).toBe("BO-2");
  expect(findEmployee(employees, { id: "old-mongo-id", name: "vipul sharma" })._id).toBe("BO-3");
  expect(findEmployee(employees, { id: "nope" })).toBeNull();
});

function FixedCc({ initial = [] }) {
  const [cc, setCc] = useState(withFixedCc(initial));
  return (
    <>
      <EmployeeMultiPicker employees={employees} value={cc} onChange={setCc} fixed={DEFAULT_CC} />
      <div data-testid="cc">{cc.map((c) => c.email).join(",")}</div>
    </>
  );
}

test("CC To starts with DA Automation, which can't be removed", () => {
  render(<FixedCc />);
  const chips = () => [...document.querySelectorAll(".MuiChip-root")];
  expect(chips().map((c) => c.textContent)).toEqual(["DA Automation"]);
  expect(chips()[0].querySelector(".MuiChip-deleteIcon")).toBeNull();
  // Add someone; only their chip can be removed, DA stays first.
  const input = screen.getByRole("combobox");
  userEvent.type(input, "ranj");
  userEvent.type(input, "{enter}");
  expect(screen.getByTestId("cc").textContent).toBe("da.automation@briskolive.com,ranjeet@x.com");
  userEvent.click(chips()[1].querySelector(".MuiChip-deleteIcon"));
  expect(screen.getByTestId("cc").textContent).toBe("da.automation@briskolive.com");
  // Backspace in the empty search box doesn't remove DA either.
  userEvent.type(input, "{backspace}");
  expect(screen.getByTestId("cc").textContent).toBe("da.automation@briskolive.com");
});

test("an existing renewal's CC list gets DA Automation added once, first", () => {
  expect(withFixedCc([{ email: "x@y.com" }, { email: "DA.Automation@briskolive.com" }]).map((c) => c.email))
    .toEqual(["da.automation@briskolive.com", "x@y.com"]);
});

test("the name list opens above the renewal form windows (zIndex 2147483647)", () => {
  render(
    <div style={{ position: "fixed", inset: 0, zIndex: 2147483647 }}>
      <Single />
    </div>
  );
  userEvent.click(screen.getByRole("combobox"));
  const popper = document.querySelector(".MuiAutocomplete-popper");
  expect(popper).not.toBeNull();
  expect(popper.style.zIndex).toBe("2147483647");
  expect(names().length).toBe(3);
});
