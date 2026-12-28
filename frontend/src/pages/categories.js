import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { UserContext } from "../context/UserContext";
import TopBar from "../bo/TopBar";
import Icon from "../bo/icons";
import {
  Pill, filterRows, includesText, sortRows, useListState, ListPanel, ListTable, ActionMenu, RecordPanel, downloadCsv,
} from "../bo/ListKit";
import "../bo/bo.css";

// Categories, on the Brisk Olive norm:
//   /categories              list page
//   /categories?category=ID  record page: rename / delete, subcategories, items
//   /categories?new=1        new category

const API = process.env.REACT_APP_API_URL || "http://localhost:3003";

const subsOf = (c) => c.subcategories || [];

const KPIS = [
  { key: "all", label: "Total", test: () => true },
  { key: "withSubs", label: "With Subcategories", tone: "success", test: (c) => subsOf(c).length > 0 },
  { key: "noSubs", label: "No Subcategories", tone: "warning", test: (c) => subsOf(c).length === 0 },
];
const FILTER_GROUPS = [
  {
    key: "subs", label: "Subcategories", options: [
      { key: "s:with", label: "With Subcategories", test: (c) => subsOf(c).length > 0 },
      { key: "s:none", label: "No Subcategories", test: (c) => subsOf(c).length === 0 },
    ],
  },
  {
    key: "items", label: "Items", options: [
      { key: "i:used", label: "Used by Items", test: (c) => c._items > 0 },
      { key: "i:unused", label: "Not Used Yet", test: (c) => c._items === 0 },
    ],
  },
];
const GROUP_BYS = [
  { key: "subs", label: "Has Subcategories", value: (c) => (subsOf(c).length ? "With Subcategories" : "No Subcategories") },
  { key: "used", label: "Used by Items", value: (c) => (c._items ? "Used by Items" : "Not Used Yet") },
];
const SEARCH_FIELDS = [
  { field: "all", label: "Category or Subcategory" },
  { field: "category", label: "Category" },
  { field: "subcategory", label: "Subcategory" },
];
const searchMatch = (c, field, q) => {
  if (field === "category") return includesText(q, c.name);
  if (field === "subcategory") return includesText(q, ...subsOf(c).map((s) => s.name));
  return includesText(q, c.name, ...subsOf(c).map((s) => s.name));
};

const COLUMNS = [
  { key: "name", label: "Category", sortValue: (c) => c.name.toLowerCase(), cell: (c) => <span className="bo-strong">{c.name}</span> },
  {
    key: "subs", label: "Subcategories", className: "bo-wrap", sortValue: (c) => subsOf(c).length,
    cell: (c) => (subsOf(c).length
      ? <span className="bo-tag-list">{subsOf(c).map((s) => <span key={s._id} className="bo-tag">{s.name}</span>)}</span>
      : <span className="bo-dash">—</span>),
  },
  { key: "subCount", label: "Subcategory Count", num: true, className: "bo-num", sortValue: (c) => subsOf(c).length, cell: (c) => subsOf(c).length },
  { key: "items", label: "Active Items", num: true, className: "bo-num", sortValue: (c) => c._items, cell: (c) => c._items },
];

async function api(path, method = "GET", body) {
  try {
    const res = await fetch(`${API}/api/categories${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.success !== false, data };
  } catch {
    return { ok: false, data: { message: "Could not reach the server. Check your connection." } };
  }
}

export default function CategoriesPage() {
  const { user } = useContext(UserContext);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const categoryId = params.get("category");
  const isNew = params.get("new") === "1";

  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const list = useListState();
  const { view, sort, selected, setSelected } = list;

  const fetchCategories = useCallback(async () => {
    const [c, r] = await Promise.all([
      api(""),
      fetch(`${API}/api/renewals`).then((res) => res.json()).catch(() => ({})),
    ]);
    if (c.ok) { setCategories(c.data.data || []); setLoadError(""); }
    else setLoadError(c.data.message || "Could not load categories");
    if (r.success) setItems(r.data || []);
    setLoading(false);
  }, []);
  useEffect(() => { fetchCategories(); }, [fetchCategories]);

  const all = useMemo(
    () => categories.map((c) => ({ ...c, _items: items.filter((i) => i.category === c.name).length })),
    [categories, items]
  );
  const rows = useMemo(
    () => sortRows(filterRows(all, view, { kpis: KPIS, filterGroups: FILTER_GROUPS, searchMatch }), sort, COLUMNS,
      (a, b) => a.name.localeCompare(b.name)),
    [all, view, sort]
  );
  const counts = useMemo(() => Object.fromEntries(KPIS.map((k) => [k.key, all.filter(k.test).length])), [all]);

  const frame = (children) => (
    <div className="bo bo-page">
      <TopBar menus={[{ label: "Categories", to: "/categories", active: true }]} />
      {children}
    </div>
  );

  if (isNew) {
    return frame(
      <>
        <RecordPanel listName="Categories" onBack={() => setParams({})} recordName="New" />
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <h2 className="bo-rec-name" style={{ marginBottom: 20 }}>New Category</h2>
            <NewCategoryForm
              onCancel={() => setParams({})}
              onSaved={(c) => { fetchCategories().then(() => setParams(c?._id ? { category: c._id } : {})); }}
            />
          </article>
        </div>
      </>
    );
  }

  if (categoryId) {
    const cat = all.find((c) => c._id === categoryId) || null;
    const index = rows.findIndex((c) => c._id === categoryId);
    return frame(
      <CategoryRecord
        key={categoryId}
        cat={cat}
        items={cat ? items.filter((i) => i.category === cat.name) : []}
        loading={loading}
        position={index >= 0 ? { index, total: rows.length } : null}
        onPrev={() => index > 0 && setParams({ category: rows[index - 1]._id })}
        onNext={() => index >= 0 && index < rows.length - 1 && setParams({ category: rows[index + 1]._id })}
        onBack={() => setParams({})}
        onChanged={fetchCategories}
        onDeleted={() => { fetchCategories(); setParams({}); }}
        onOpenItem={(id) => navigate(`/?item=${encodeURIComponent(id)}`)}
      />
    );
  }

  const grouping = GROUP_BYS.find((g) => g.key === view.groupBy);
  const chosen = () => rows.filter((c) => selected.has(c._id));
  const exportSelected = () =>
    downloadCsv(
      `categories-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Category", "Subcategories", "Active Items"],
      chosen().map((c) => [c.name, subsOf(c).map((s) => s.name).join(", "), c._items])
    );
  const deleteSelected = async () => {
    const list = chosen();
    const used = list.filter((c) => c._items > 0);
    const msg = `Delete ${list.length} categor${list.length === 1 ? "y" : "ies"}?` +
      (used.length ? ` ${used.map((c) => c.name).join(", ")} ${used.length === 1 ? "is" : "are"} still used by items.` : "");
    if (!window.confirm(msg)) return;
    for (const c of list) await api(`/${c._id}`, "DELETE");
    setSelected(new Set());
    fetchCategories();
  };

  return frame(
    <>
      <ListPanel
        title="Categories"
        kpis={KPIS}
        counts={counts}
        list={list}
        filterGroups={FILTER_GROUPS}
        groupBys={GROUP_BYS}
        searchFields={SEARCH_FIELDS}
        searchPlaceholder="Search categories or subcategories…"
        favoritesKey={`bo.favorites.categories.${user?.email || ""}`}
        primary={
          <button className="bo-primary" type="button" onClick={() => setParams({ new: "1" })}>
            <Icon name="plus" size={14} strokeWidth={3} />New Category
          </button>
        }
        actions={[{ label: "Export", onClick: exportSelected }, { label: "Delete", onClick: deleteSelected, danger: true }]}
        total={rows.length}
        grouping={grouping}
      />
      <ListTable
        list={list}
        rows={rows}
        columns={COLUMNS}
        grouping={grouping}
        onOpen={(c) => setParams({ category: c._id })}
        rowLabel={(c) => c.name}
        loading={loading}
        loadingText="Loading categories…"
        error={loadError}
        emptyText={all.length ? "No categories match this search." : "No categories yet."}
      />
    </>
  );
}

function NewCategoryForm({ onCancel, onSaved }) {
  const [name, setName] = useState("");
  const [subs, setSubs] = useState([""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    if (!name.trim()) return setError("Give the category a name.");
    setBusy(true);
    setError("");
    const r = await api("", "POST", { name: name.trim() });
    if (!r.ok) { setBusy(false); return setError(r.data.message || "Could not create the category"); }
    const created = r.data.data;
    for (const s of subs.map((x) => x.trim()).filter(Boolean)) {
      if (created?._id) await api(`/${created._id}/subcategories`, "POST", { name: s });
    }
    setBusy(false);
    onSaved(created);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 520 }}>
      <div className="bo-field">
        <label>Name<span className="req">*</span></label>
        <input className="bo-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Software Licence" />
      </div>
      <div className="bo-field">
        <label>Subcategories</label>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {subs.map((s, i) => (
            <div key={i} style={{ display: "flex", gap: 8 }}>
              <input className="bo-input" value={s} placeholder="Subcategory name" aria-label={`Subcategory ${i + 1}`}
                onChange={(e) => setSubs((x) => x.map((v, j) => (j === i ? e.target.value : v)))} />
              {subs.length > 1 && (
                <button type="button" className="bo-secondary" aria-label="Remove" onClick={() => setSubs((x) => x.filter((_, j) => j !== i))}>×</button>
              )}
            </div>
          ))}
          <button type="button" className="bo-secondary" style={{ alignSelf: "flex-start" }} onClick={() => setSubs((x) => [...x, ""])}>
            <Icon name="plus" size={14} />Add Another
          </button>
        </div>
      </div>
      {error && <div className="bo-err">{error}</div>}
      <div className="bo-form-actions" style={{ borderTop: "1px solid var(--divider)", paddingTop: 20 }}>
        <button type="button" className="bo-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Create Category"}</button>
        <button type="button" className="bo-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// ── Record page ───────────────────────────────────────────────────────────
function CategoryRecord({ cat, items, loading, position, onPrev, onNext, onBack, onChanged, onDeleted, onOpenItem }) {
  const [tab, setTab] = useState("subs");
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [editingSub, setEditingSub] = useState(null); // subcategory _id
  const [subName, setSubName] = useState("");
  const [newSub, setNewSub] = useState("");
  const [error, setError] = useState("");

  const panel = (actions) => (
    <RecordPanel position={position} onPrev={onPrev} onNext={onNext} listName="Categories" onBack={onBack} recordName={cat ? cat.name : "Category"}>
      {actions}
    </RecordPanel>
  );
  if (!cat) {
    return (
      <>
        {panel()}
        <div className="bo-sheet-ground">
          <article className="bo-sheet">
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>{loading ? "Loading category…" : "This category doesn't exist or was deleted."}</p>
          </article>
        </div>
      </>
    );
  }

  const run = async (call, after) => {
    setError("");
    const r = await call();
    if (!r.ok) return setError(r.data.message || "Could not save");
    after?.();
    onChanged();
  };
  const rename = () => name.trim() && run(() => api(`/${cat._id}`, "PUT", { name: name.trim() }), () => setRenaming(false));
  const remove = async () => {
    const warn = items.length ? ` ${items.length} item${items.length === 1 ? " still uses" : "s still use"} it.` : "";
    if (!window.confirm(`Delete ${cat.name}?${warn}`)) return;
    const r = await api(`/${cat._id}`, "DELETE");
    if (r.ok) onDeleted(); else setError(r.data.message || "Could not delete the category");
  };
  const addSub = () => newSub.trim() && run(() => api(`/${cat._id}/subcategories`, "POST", { name: newSub.trim() }), () => setNewSub(""));
  const renameSub = (id) => subName.trim() && run(() => api(`/${cat._id}/subcategories/${id}`, "PUT", { name: subName.trim() }), () => setEditingSub(null));
  const removeSub = (s) => window.confirm(`Delete the subcategory ${s.name}?`) && run(() => api(`/${cat._id}/subcategories/${s._id}`, "DELETE"));

  const subs = subsOf(cat);
  const itemCount = (s) => items.filter((i) => i.subcategory === s.name).length;

  return (
    <>
      {panel(
        <>
          <div><button className="bo-primary" type="button" onClick={() => { setRenaming(true); setName(cat.name); }}>Rename</button></div>
          <div className="bo-segs">
            <ActionMenu seg items={[{ label: "Delete", onClick: remove, danger: true }]} />
          </div>
          <span />
        </>
      )}
      <div className="bo-sheet-ground">
        <article className="bo-sheet">
          <div className="bo-rec-head">
            <div style={{ minWidth: 0, flex: "1 1 360px" }}>
              {renaming ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "4px 0 6px", flexWrap: "wrap" }}>
                  <input className="bo-input" autoFocus value={name} onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setRenaming(false); }}
                    style={{ maxWidth: 360, fontSize: 18 }} aria-label="Category name" />
                  <button className="bo-primary" type="button" onClick={rename} disabled={!name.trim()}>Save</button>
                  <button className="bo-secondary" type="button" onClick={() => setRenaming(false)}>Cancel</button>
                </div>
              ) : (
                <h2 className="bo-rec-name">{cat.name}</h2>
              )}
              <span style={{ display: "inline-flex", gap: 6 }}>
                <Pill tone={subs.length ? "success" : "warning"}>{subs.length ? "With Subcategories" : "No Subcategories"}</Pill>
              </span>
            </div>
            <div className="bo-stats">
              <div className="bo-stat"><span><b>{subs.length}</b>Subcategories</span></div>
              <div className="bo-stat"><span><b>{items.length}</b>Active Items</span></div>
            </div>
          </div>

          {error && <div className="bo-callout danger"><b>Not Saved</b><div>{error}</div></div>}

          <div className="bo-tabs" role="tablist">
            {[["subs", `Subcategories (${subs.length})`], ["items", `Items (${items.length})`]].map(([k, label]) => (
              <button key={k} className="bo-tab" role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>

          {tab === "subs" && (
            <div role="tabpanel" style={{ paddingTop: 20 }}>
              <div className="bo-table-wrap" style={{ border: "1px solid var(--divider)", borderRadius: 6 }}>
                <table className="bo-table">
                  <thead><tr><th className="bo-th">Subcategory</th><th className="bo-th bo-num">Active Items</th><th className="bo-th" style={{ width: 200 }} /></tr></thead>
                  <tbody>
                    {subs.map((s) => (
                      <tr key={s._id} className="bo-row" style={{ cursor: "default" }}>
                        <td className="bo-td">
                          {editingSub === s._id ? (
                            <input className="bo-input" autoFocus value={subName} onChange={(e) => setSubName(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") renameSub(s._id); if (e.key === "Escape") setEditingSub(null); }}
                              aria-label="Subcategory name" style={{ maxWidth: 320 }} />
                          ) : s.name}
                        </td>
                        <td className="bo-td bo-num">{itemCount(s)}</td>
                        <td className="bo-td" style={{ textAlign: "right" }}>
                          <span style={{ display: "inline-flex", gap: 6 }}>
                            {editingSub === s._id ? (
                              <>
                                <button className="bo-primary" type="button" style={{ height: 28 }} onClick={() => renameSub(s._id)}>Save</button>
                                <button className="bo-secondary" type="button" style={{ height: 28 }} onClick={() => setEditingSub(null)}>Cancel</button>
                              </>
                            ) : (
                              <>
                                <button className="bo-secondary" type="button" style={{ height: 28 }} onClick={() => { setEditingSub(s._id); setSubName(s.name); }}>Rename</button>
                                <button className="bo-secondary bo-danger-btn" type="button" style={{ height: 28 }} onClick={() => removeSub(s)}>Delete</button>
                              </>
                            )}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {!subs.length && <tr><td colSpan={3} className="bo-empty-row">No subcategories yet.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12, maxWidth: 520 }}>
                <input className="bo-input" value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder="New subcategory name"
                  aria-label="New subcategory" onKeyDown={(e) => { if (e.key === "Enter") addSub(); }} />
                <button className="bo-secondary" type="button" onClick={addSub} disabled={!newSub.trim()}>
                  <Icon name="plus" size={14} />Add Another
                </button>
              </div>
            </div>
          )}

          {tab === "items" && (
            <div role="tabpanel" style={{ paddingTop: 20 }}>
              <div className="bo-table-wrap" style={{ border: "1px solid var(--divider)", borderRadius: 6 }}>
                <table className="bo-table">
                  <thead><tr>{["Item ID", "Item", "Subcategory", "Renewer"].map((h) => <th key={h} className="bo-th">{h}</th>)}</tr></thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.item_id} className="bo-row" onClick={() => onOpenItem(i.item_id)}>
                        <td className="bo-td"><span className="bo-strong">{i.item_id}</span></td>
                        <td className="bo-td">{i.item_name}</td>
                        <td className="bo-td">{i.subcategory || <span className="bo-dash">—</span>}</td>
                        <td className="bo-td">{i.renewer_name || i.emp_name || <span className="bo-dash">—</span>}</td>
                      </tr>
                    ))}
                    {!items.length && <tr><td colSpan={4} className="bo-empty-row">No active items use this category.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </article>
      </div>
    </>
  );
}
