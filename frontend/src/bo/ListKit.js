import React, { useEffect, useState } from "react";
import { useDismiss } from "./TopBar";
import Icon, { Caret } from "./icons";

// Shared pieces of the Brisk Olive ListPageTemplate / FormPageTemplate.
// A list page describes itself with:
//   kpis:         [{ key, label, tone, test(row) }]            first is "all"
//   filterGroups: [{ key, label, options: [{ key, label, test(row) }] }]
//   groupBys:     [{ key, label, value(row), adminOnly? }]
//   view:         { kpi, filters: [optionKey], search: [{ field, value }], groupBy }

export const BLANK_VIEW = { kpi: "all", filters: [], search: [], groupBy: "" };

export const crumbBtn = { border: 0, background: "none", padding: 0, font: "inherit", cursor: "pointer" };

export const Pill = ({ tone, children }) => <span className={`bo-pill ${tone || ""}`}>{children}</span>;

export const DateCell = ({ date, time }) =>
  date ? <>{date}{time && <span className="bo-sub">{time}</span>}</> : <span className="bo-dash">—</span>;

export const optionIndex = (filterGroups) =>
  Object.fromEntries(filterGroups.flatMap((g) => g.options.map((o) => [o.key, { ...o, group: g.key }])));

// Options in a filter group are OR'd, groups are AND'd, search facets AND'd.
// searchMatch(row, field, lowercasedValue) -> boolean
export function filterRows(rows, view, { kpis, filterGroups, searchMatch }) {
  const kpi = kpis.find((k) => k.key === view.kpi) || kpis[0];
  const index = optionIndex(filterGroups);
  const byGroup = {};
  view.filters.forEach((f) => { const o = index[f]; if (o) (byGroup[o.group] = byGroup[o.group] || []).push(o.test); });
  return rows.filter((r) =>
    kpi.test(r) &&
    Object.values(byGroup).every((tests) => tests.some((fn) => fn(r))) &&
    view.search.every(({ field, value }) => searchMatch(r, field, value.toLowerCase()))
  );
}

export const includesText = (q, ...values) => values.some((v) => String(v ?? "").toLowerCase().includes(q));

// ── Title row: H1 + KPI chips + Reset Filters ─────────────────────────────
export function TitleRow({ title, kpis, counts, view, setView, onReset }) {
  return (
    <div className="bo-prow bo-prow-title">
      <div className="bo-title-left">
        <h1 className="bo-h1">{title}</h1>
        {kpis.length > 0 && (
          <div className="bo-kpis" role="group" aria-label="Quick filters">
            {kpis.map((k) => (
              <button
                key={k.key}
                type="button"
                className={`bo-kpi ${counts[k.key] ? k.tone || "" : "muted"}`}
                aria-pressed={view.kpi === k.key && k.key !== "all"}
                onClick={() => setView((v) => ({ ...v, kpi: v.kpi === k.key ? "all" : k.key }))}
              >
                <b>{counts[k.key] ?? 0}</b>{k.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {onReset && (
        <button className="bo-btn" type="button" onClick={onReset}>
          <Icon name="reset" />Reset Filters
        </button>
      )}
    </div>
  );
}

// ── Search box with facets ────────────────────────────────────────────────
// fields: [{ field, label }] — the first is the default for Enter.
export function SearchBox({ view, setView, kpis, filterGroups, groupBys, fields, placeholder }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  const index = optionIndex(filterGroups);
  const labelOf = (field) => (fields.find((f) => f.field === field) || fields[0]).label;

  const kpi = kpis.find((k) => k.key === view.kpi);
  const facets = [];
  if (kpi && kpi.key !== "all") facets.push({ id: "kpi", icon: "filter", label: kpi.label, remove: (v) => ({ ...v, kpi: "all" }) });
  filterGroups.forEach((g) => {
    const on = g.options.filter((o) => view.filters.includes(o.key));
    if (on.length) facets.push({
      id: `f-${g.key}`, icon: "filter", label: on.map((o) => o.label).join(" or "),
      remove: (v) => ({ ...v, filters: v.filters.filter((f) => index[f]?.group !== g.key) }),
    });
  });
  view.search.forEach((s, i) => facets.push({
    id: `s-${i}`, icon: "search", label: `${labelOf(s.field)}: ${s.value}`,
    remove: (v) => ({ ...v, search: v.search.filter((_, j) => j !== i) }),
  }));
  const grp = groupBys.find((g) => g.key === view.groupBy);
  if (grp) facets.push({ id: "g", icon: "groupBy", label: grp.label, remove: (v) => ({ ...v, groupBy: "" }) });

  const add = (field) => {
    const value = text.trim();
    if (!value) return;
    setView((v) => ({ ...v, search: [...v.search, { field, value }] }));
    setText("");
    setOpen(false);
  };

  return (
    <label className="bo-search" ref={ref}>
      <Icon name="search" />
      {facets.map((f) => (
        <span className="bo-facet" key={f.id}>
          <span className="bo-facet-ic"><Icon name={f.icon} size={12} /></span>
          {f.label}
          <button type="button" aria-label={`Remove ${f.label}`} onClick={(e) => { e.preventDefault(); setView(f.remove); }}>×</button>
        </span>
      ))}
      <input
        type="search"
        value={text}
        placeholder={facets.length ? "" : placeholder}
        aria-label="Search"
        onChange={(e) => { setText(e.target.value); setOpen(!!e.target.value.trim()); }}
        onFocus={() => setOpen(!!text.trim())}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); add(fields[0].field); }
          if (e.key === "Backspace" && !text && facets.length) setView(facets[facets.length - 1].remove);
        }}
      />
      {open && text.trim() && (
        <div className="bo-suggest" role="listbox">
          {fields.map((o) => (
            <button key={o.field} type="button" className="bo-dd-item" onClick={(e) => { e.preventDefault(); add(o.field); }}>
              Search <b>{o.label}</b> for: <b>{text.trim()}</b>
            </button>
          ))}
        </div>
      )}
    </label>
  );
}

export function MenuButton({ icon, label, children, iconStroke }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  return (
    <div className="bo-dd-wrap" ref={ref}>
      <button className="bo-seg" type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name={icon} size={14} strokeWidth={iconStroke || 2} />{label}<Caret />
      </button>
      {open && <div className="bo-dd" role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function FiltersMenu({ filterGroups, view, setView }) {
  const toggle = (key) => setView((v) => ({
    ...v, filters: v.filters.includes(key) ? v.filters.filter((f) => f !== key) : [...v.filters, key],
  }));
  return (
    <MenuButton icon="filter" label="Filters">
      {() => filterGroups.map((g, i) => (
        <React.Fragment key={g.key}>
          {i > 0 && <div className="bo-dd-sep" />}
          {g.options.map((o) => (
            <button key={o.key} type="button" className="bo-dd-item" role="menuitemcheckbox"
              aria-checked={view.filters.includes(o.key)} onClick={() => toggle(o.key)}>
              {o.label}
            </button>
          ))}
        </React.Fragment>
      ))}
    </MenuButton>
  );
}

export function GroupByMenu({ groupBys, view, setView }) {
  return (
    <MenuButton icon="groupBy" label="Group By" iconStroke={3}>
      {(close) => groupBys.map((g) => (
        <button key={g.key} type="button" className="bo-dd-item" role="menuitemradio"
          aria-checked={view.groupBy === g.key}
          onClick={() => { setView((v) => ({ ...v, groupBy: v.groupBy === g.key ? "" : g.key })); close(); }}>
          {g.label}
        </button>
      ))}
    </MenuButton>
  );
}

// Saved searches, kept in this browser per person.
export function FavoritesMenu({ view, setView, storageKey }) {
  const [favs, setFavs] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storageKey)) || []; } catch { return []; }
  });
  const [name, setName] = useState("");
  const save = (list) => { setFavs(list); localStorage.setItem(storageKey, JSON.stringify(list)); };

  return (
    <MenuButton icon="star" label="Favorites">
      {(close) => (
        <>
          {favs.map((f, i) => (
            <div key={f.name} style={{ display: "flex", alignItems: "center" }}>
              <button type="button" className="bo-dd-item" onClick={() => { setView({ ...BLANK_VIEW, ...f.view }); close(); }}>{f.name}</button>
              <button type="button" aria-label={`Delete ${f.name}`} onClick={() => save(favs.filter((_, j) => j !== i))}
                style={{ border: 0, background: "none", cursor: "pointer", color: "var(--ink-muted)", padding: "0 14px", fontSize: 16 }}>×</button>
            </div>
          ))}
          {favs.length > 0 && <div className="bo-dd-sep" />}
          <div className="bo-dd-head">Save Current Search</div>
          <form className="bo-dd-input" onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return;
            save([...favs.filter((f) => f.name !== n), { name: n, view }]);
            setName("");
            close();
          }}>
            <input className="bo-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Favorite name" />
            <button className="bo-primary" type="submit" disabled={!name.trim()}>Save</button>
          </form>
        </>
      )}
    </MenuButton>
  );
}

// items: [{ label, onClick, danger? }]. seg = the record panel's Action,
// joined to Print; otherwise the list's stand-alone Action.
export function ActionMenu({ items, label = "Action", seg = false }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  if (!items.length) return null;
  return (
    <div className="bo-dd-wrap" ref={ref}>
      <button className={`bo-seg${seg ? "" : " solo"}`} type="button" style={seg ? { height: 28 } : undefined}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}<Caret />
      </button>
      {open && (
        <div className="bo-dd" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" className="bo-dd-item" role="menuitem"
              style={it.danger ? { color: "var(--danger)" } : undefined}
              onClick={() => { setOpen(false); it.onClick(); }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Pager({ page, setPage, perPage, setPerPage, total }) {
  const from = total ? page * perPage + 1 : 0;
  const to = Math.min(total, (page + 1) * perPage);
  const lastPage = Math.max(0, Math.ceil(total / perPage) - 1);
  return (
    <span className="bo-pager">
      <select className="bo-select" aria-label="Records per page" value={perPage} onChange={(e) => { setPerPage(+e.target.value); setPage(0); }}>
        <option value={80}>80</option>
        <option value={200}>200</option>
      </select>
      <span className="bo-pager-count">{from}–{to} / {total}</span>
      <span className="bo-join">
        <button className="bo-icon-btn" type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="prev" size={16} strokeWidth={2.5} /></button>
        <button className="bo-icon-btn" type="button" aria-label="Next page" disabled={page >= lastPage} onClick={() => setPage((p) => p + 1)}><Icon name="next" size={16} strokeWidth={2.5} /></button>
      </span>
    </span>
  );
}

// Record page control panel: ‹ n/N › + "List / Record", then the actions row.
export function RecordPanel({ position, onPrev, onNext, listName, onBack, recordName, children }) {
  return (
    <div className="bo-panel" style={{ gap: 14 }}>
      <div className="bo-prow" style={{ minHeight: 32, gap: 14 }}>
        {position !== undefined && (
          <span className="bo-rec-pager" role="group" aria-label="Record pager">
            <button type="button" aria-label="Previous record" disabled={!position || position.index === 0} onClick={onPrev}><Icon name="prev" size={16} strokeWidth={2.5} /></button>
            <span>{position ? `${position.index + 1}/${position.total}` : "—"}</span>
            <button type="button" aria-label="Next record" disabled={!position || position.index >= position.total - 1} onClick={onNext}><Icon name="next" size={16} strokeWidth={2.5} /></button>
          </span>
        )}
        <h1 className="bo-h1" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          <button type="button" className="bo-crumb" onClick={onBack} style={crumbBtn}>{listName}</button>{" "}
          <span className="bo-crumb-sep">/</span> {recordName}
        </h1>
      </div>
      <div className="bo-prow bo-prow-actions">{children || <><div /><span /><span /></>}</div>
    </div>
  );
}

// Lime table body for grouped rows: collapsible group headers + total.
export function GroupedRows({ rows, grouping, colSpan, collapsed, setCollapsed, renderRow }) {
  const groups = [];
  const index = {};
  rows.forEach((r) => {
    const g = grouping.value(r);
    if (!(g in index)) { index[g] = groups.length; groups.push({ name: g, items: [] }); }
    groups[index[g]].items.push(r);
  });
  return (
    <>
      {groups.map((g) => {
        const shut = collapsed.has(g.name);
        return (
          <React.Fragment key={g.name}>
            <tr className="bo-grp" onClick={() => setCollapsed((s) => { const n = new Set(s); shut ? n.delete(g.name) : n.add(g.name); return n; })}>
              <td colSpan={colSpan}>
                <Icon name={shut ? "right" : "down"} size={14} />{g.name} <span>({g.items.length})</span>
              </td>
            </tr>
            {!shut && g.items.map(renderRow)}
          </React.Fragment>
        );
      })}
      <tr className="bo-tot"><td colSpan={colSpan}>Total {rows.length}</td></tr>
    </>
  );
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export function downloadCsv(filename, head, lines) {
  const body = [head, ...lines].map((r) => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\ufeff" + body], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ── List state + lime table ───────────────────────────────────────────────
// Kept in the page (not the table) so the breadcrumb on a record page returns
// to the same search, sort, page and grouping.
export function useListState(resetKeys = []) {
  const [view, setView] = useState(BLANK_VIEW);
  const [sort, setSort] = useState(null); // { key, dir: 1 | -1 }
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(80);
  const [selected, setSelected] = useState(() => new Set());
  const [collapsed, setCollapsed] = useState(() => new Set());
  // Reset paging and ticks whenever the result set changes shape.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(0); setSelected(new Set()); }, [view, ...resetKeys]);
  const reset = () => { setView(BLANK_VIEW); setSort(null); };
  const onSort = (key) => setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));
  return { view, setView, sort, setSort, onSort, page, setPage, perPage, setPerPage, selected, setSelected, collapsed, setCollapsed, reset };
}

// Sorts by the chosen column, else by defaultSort (a comparator) if given.
export function sortRows(rows, sort, columns, defaultSort) {
  if (!sort) return defaultSort ? [...rows].sort(defaultSort) : rows;
  const col = columns.find((c) => c.key === sort.key);
  if (!col) return rows;
  return [...rows].sort((a, b) => {
    const x = col.sortValue(a), y = col.sortValue(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
  });
}

// columns: [{ key, label, sortValue(row), cell(row), num?, className? }]
export function ListTable({ list, rows, columns, grouping, onOpen, rowLabel, loading, loadingText, error, emptyText }) {
  const { sort, onSort, page, perPage, selected, setSelected, collapsed, setCollapsed } = list;
  const pageRows = grouping ? rows : rows.slice(page * perPage, page * perPage + perPage);
  const pageIds = pageRows.map((r) => r._id);
  const allTicked = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s);
    if (allTicked) pageIds.forEach((id) => n.delete(id)); else pageIds.forEach((id) => n.add(id));
    return n;
  });
  const span = columns.length + 1;

  const renderRow = (r) => (
    <tr key={r._id} className={`bo-row${selected.has(r._id) ? " bo-sel" : ""}`} onClick={() => onOpen(r)}>
      <td className="bo-td" onClick={(e) => e.stopPropagation()}>
        <input className="bo-cb" type="checkbox" checked={selected.has(r._id)} onChange={() => toggle(r._id)} aria-label={`Select ${rowLabel(r)}`} />
      </td>
      {columns.map((c) => <td key={c.key} className={`bo-td ${c.className || ""}`}>{c.cell(r)}</td>)}
    </tr>
  );

  let body;
  if (loading) body = <tr><td colSpan={span} className="bo-empty-row">{loadingText || "Loading…"}</td></tr>;
  else if (error) body = <tr><td colSpan={span} className="bo-empty-row" style={{ color: "var(--danger)" }}>{error}</td></tr>;
  else if (!rows.length) body = <tr><td colSpan={span} className="bo-empty-row">{emptyText}</td></tr>;
  else if (grouping) body = <GroupedRows rows={rows} grouping={grouping} colSpan={span} collapsed={collapsed} setCollapsed={setCollapsed} renderRow={renderRow} />;
  else body = pageRows.map(renderRow);

  return (
    <div className="bo-body">
      <div className="bo-table-wrap">
        <table className="bo-table">
          <thead>
            <tr>
              <th className="bo-th" style={{ width: 36 }}>
                <input className="bo-cb" type="checkbox" checked={allTicked} onChange={toggleAll} aria-label="Select all" />
              </th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={`bo-th ${c.num ? "bo-num" : ""}`}
                  data-sort
                  aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                  onClick={() => onSort(c.key)}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
    </div>
  );
}

// The three-row control panel of a list page.
// primary: the left-hand button(s); actions: Action menu items when rows are ticked.
export function ListPanel({ title, kpis = [], counts = {}, list, filterGroups, groupBys, searchFields, searchPlaceholder, favoritesKey, primary, actions, total, grouping }) {
  const { view, setView, selected, page, setPage, perPage, setPerPage, reset } = list;
  return (
    <div className="bo-panel">
      <TitleRow title={title} kpis={kpis} counts={counts} view={view} setView={setView} onReset={reset} />
      <div className="bo-prow bo-prow-search">
        <SearchBox view={view} setView={setView} kpis={kpis.length ? kpis : [{ key: "all", test: () => true }]}
          filterGroups={filterGroups} groupBys={groupBys} fields={searchFields} placeholder={searchPlaceholder} />
        <div className="bo-segs" role="group" aria-label="Search panel">
          <FiltersMenu filterGroups={filterGroups} view={view} setView={setView} />
          <GroupByMenu groupBys={groupBys} view={view} setView={setView} />
          <FavoritesMenu view={view} setView={setView} storageKey={favoritesKey} />
        </div>
      </div>
      <div className="bo-prow bo-prow-actions">
        {selected.size ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="bo-selcount"><strong>{selected.size}</strong> selected</span>
            <ActionMenu items={actions} />
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>{primary}</div>
        )}
        <span />
        <div>{!grouping && <Pager page={page} setPage={setPage} perPage={perPage} setPerPage={setPerPage} total={total} />}</div>
      </div>
    </div>
  );
}
