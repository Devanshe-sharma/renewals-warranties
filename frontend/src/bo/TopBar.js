import React, { useContext, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { UserContext } from "../context/UserContext";
import { useLayout } from "../context/LayoutContext";
import Icon from "./icons";

// The dashboard name in the top bar, like "HR Dashboard" in HR-Forms.
export const DASHBOARD_NAME = "Admin Dashboard";

const initials = (name) =>
  (name || "?").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

// Closes a dropdown on an outside click or Escape.
export function useDismiss(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);
  return ref;
}

/**
 * The 56px lime bar: dashboard name, the module's sub-menus, account menu.
 * menus: [{ label, to, active }]
 */
export default function TopBar({ menus = [] }) {
  const { user, logout } = useContext(UserContext);
  const { isMobile, setMenuOpen } = useLayout();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);

  return (
    <header className="bo-top">
      <nav className="bo-top-nav" aria-label="Module">
        {isMobile && (
          <button className="bo-menu-btn" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" size={20} />
          </button>
        )}
        <span className="bo-top-title">{DASHBOARD_NAME}</span>
        {menus.map((m) => (
          <Link key={m.to} to={m.to} className="bo-menu" aria-current={m.active ? "page" : undefined}>
            {m.label}
          </Link>
        ))}
      </nav>
      {user && (
        <div className="bo-dd-wrap" ref={ref}>
          <button className="bo-user" type="button" aria-label="Account menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <span className="bo-avatar">{initials(user.name)}</span>
            <span className="bo-user-name">{user.name}</span>
            <Icon name="down" size={14} />
          </button>
          {open && (
            <div className="bo-dd right" role="menu">
              <div className="bo-dd-head" style={{ color: "var(--ink-strong)", fontSize: 14 }}>{user.name}</div>
              <div className="bo-dd-head" style={{ fontWeight: 400, paddingBottom: 8 }}>{user.email}</div>
              <div className="bo-dd-sep" />
              <button className="bo-dd-item" role="menuitem" type="button" onClick={() => { setOpen(false); logout(); }} style={{ color: "var(--danger)" }}>
                <Icon name="logout" size={16} />Logout
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
