---
name: project-sidebar
description: Arsitektur sidebar navbar frontend/index.html — grouped nav, flyout, collapsible groups, permission integration
metadata:
  type: project
---

# Sidebar Navbar Architecture

Implemented 2026-06-06. Commit `098a538` + post-commit CSS fixes.

**Why:** Sidebar lama flat 18 item tidak scalable. Redesign ke Untitled UI style: hover flyout saat collapsed, collapsible groups saat expanded.

**How to apply:** Saat ada task tambah/hapus nav item atau ubah grouping, ikuti struktur di bawah.

## Layout

- **Collapsed** (68px): icon-only, hover group icon → flyout panel muncul, klik → pin flyout
- **Expanded** (200px): icon + label, group header jadi section label, klik header → toggle children

## HTML Structure (`frontend/index.html` ~line 2244)

```
Standalone: .ni[data-perm][onclick=go()]
Group header: .ni.ni-group-header[id="grp-ops"][onclick=sbClickGroup][onmouseenter=sbHoverGroup][onmouseleave=sbLeaveSidebar]
Group children: .ni-group-children[id="grp-ops-ch"]
  Children: .ni[data-perm][onclick=go()]
```

## Groups

| ID | Label | Items |
|---|---|---|
| grp-ops | Operasional | tasks, deadlines, pengadaan, keuangan, absensi |
| grp-master | Master Data | pelanggan, database, supplier, produk, katalog, calc |
| grp-mkt | Marketing | leads, portfolio, blog, media |

## Key JS Functions (~line 7255)

| Function | Purpose |
|---|---|
| `sbClickGroup(id, e)` | Expanded: toggle open/close. Collapsed: toggle pin flyout |
| `sbHoverGroup(id, e)` | Show flyout without pinning |
| `sbLeaveSidebar()` | Start 220ms close timer if not pinned |
| `sbKeepFlyout()` | Cancel close timer (called from flyout `onmouseenter`) |
| `sbDismissFlyout()` | Close pinned flyout (called from `<main onclick>`) |
| `_sbShowFlyout(id, y, pinned)` | Render flyout HTML + position |
| `sbCloseFlyout()` | Hide flyout, remove pinned class |
| `sbInitGroups()` | Restore group open/closed state from localStorage |

## Flyout Portal

- Created in `initSidebar()` via `document.createElement` → `document.body.appendChild`
- `el.onmouseenter = sbKeepFlyout` — PENTING: tanpa ini flyout hilang saat mouse geser ke panel
- `el.onmouseleave = sbLeaveSidebar`
- CSS: `position: fixed; left: 76px; z-index: 200`

## Permission Integration

`rSidebarPermissions()` hides/shows `[data-perm]` items as before, plus:
- Loop extra setelah main loop: hide group header + children if all children hidden
- Group header itself has no `data-perm` — handled separately

## go() Integration

After navigation, `go(p)` removes `child-on` from all group headers, then adds it to the parent group of the current page via `_sbChildGroup` reverse lookup.

## CSS Classes (~line 485–730)

| Class | Purpose |
|---|---|
| `.ni-group-header` | Base group header |
| `.ni-group-header.open` | Expanded + children visible (chevron rotated) |
| `.ni-group-header.child-on` | Active child in this group |
| `.ni-group-header.pinned` | Flyout pinned (collapsed mode) |
| `.ni-group-children` | Children container, max-height transition |
| `.ni-group-children.open` | Children visible (max-height: 320px) |
| `.sb-flyout-item` | Flyout child item |
| `.sb-flyout-item.on` | Active flyout item |
