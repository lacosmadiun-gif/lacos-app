# Frontend Module Map

`frontend/index.html` is now mostly the shell document for markup plus the module manifest loader. Page and helper logic lives under `frontend/modules/`.

## Boot Rules

- Scripts are loaded as classic browser scripts through `module-loader.js`, not ES modules yet.
- Load order is centralized in `module-manifest.js` because most modules still share legacy globals.
- Keep `./modules/core/app-state.js` in `<head>` before `runtime-config.js` creates `APP_STATE`.
- Keep `runtime-config.js`, `shell-ui.js`, and `legacy-state.js` before page modules.
- Keep finance partials before `finance-keuangan.js`, `finance-jurnal-coa.js`, and `finance-laporan.js`.
- Keep `app-bootstrap.js` before `procurement.js`, `payables.js`, finance core modules, and `app-init.js`.
- Keep `app-init.js` after app logic modules because it calls `init()`.
- `finance-modals.js` runs after `app-init.js` to preserve the previous parse order where the final finance modal markup appeared after `init()`.

## Current Load Order

1. `order-workflow.js` (head script)
2. `core/app-state.js` (head script)
3. `module-manifest.js`
4. `module-loader.js`
5. The remaining ordered app modules listed in `APP_MODULE_SCRIPTS`.

When adding, removing, or moving a script after the head scripts, edit `frontend/modules/module-manifest.js` and update this README only if the dependency rules or domain map change.

## Domain Map

- Core shell/runtime: `core/app-state.js`, `core/runtime-config.js`, `core/shell-ui.js`, `core/legacy-state.js`, `core/app-runtime.js`, `core/data-loader.js`, `core/navigation.js`, `core/global-search.js`, `core/header-search.js`, `core/media-utils.js`, `core/ui-controls.js`, `core/app-bootstrap.js`, `core/app-init.js`
- Sales/orders: `order-workflow.js`, `pages/orders-state.js`, `pages/orders-*.js`, `pages/order-documents.js`
- Operations: `pages/timeline.js`, `pages/tasks-checklist.js`, `pages/deadlines.js`, `pages/attendance.js`, `pages/dashboard.js`
- Master/data tools: `pages/database.js`, `pages/data-dump.js`, `pages/masters-leads.js`, `pages/material-import-export.js`, `pages/material-supplier-forms.js`, `pages/products.js`
- PDF/templates: `pages/pdf-template-defaults.js`, `pages/pdf-render-engine.js`, `pages/pdf-template-manager.js`, `pages/pdf-visual-designer.js`
- Media/catalog: `pages/settings.js`, `pages/hero-media-settings.js`, `pages/media-tabs.js`, `pages/brand-logos.js`, `pages/neon-fonts.js`, `pages/public-catalog.js`, `pages/portfolio.js`, `pages/blog.js`, `pages/media.js`, `pages/product-photos.js`
- Procurement/payables: `pages/procurement.js`, `pages/payables.js`
- Finance: `pages/finance-*.js`

## Remaining Inline Script

- Theme boot: early body class toggle, intentionally inline to avoid a flash before CSS class is applied.

Comment-only wrapper scripts were removed from `index.html`; loader notes are HTML comments.
