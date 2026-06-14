# Frontend Module Map

`frontend/index.html` is now mostly the shell document for markup plus the ordered classic-script loader list. Page and helper logic lives under `frontend/modules/`.

## Boot Rules

- Scripts are loaded as classic browser scripts, not ES modules yet.
- Load order is part of the contract because most modules still share legacy globals.
- Keep `./modules/core/app-state.js` in `<head>` before `runtime-config.js` creates `APP_STATE`.
- Keep `runtime-config.js`, `shell-ui.js`, and `legacy-state.js` before page modules.
- Keep finance partials before `finance-keuangan.js`, `finance-jurnal-coa.js`, and `finance-laporan.js`.
- Keep `app-bootstrap.js` before `procurement.js`, `payables.js`, finance core modules, and `app-init.js`.
- Keep `app-init.js` after app logic modules because it calls `init()`.
- `finance-modals.js` runs after `app-init.js` to preserve the previous parse order where the final finance modal markup appeared after `init()`.

## Current Load Order

1. `order-workflow.js`
2. `core/app-state.js`
3. `core/runtime-config.js`
4. `core/shell-ui.js`
5. `core/legacy-state.js`
6. `pages/finance-transactions.js`
7. `pages/finance-trial-balance.js`
8. `pages/finance-pl-aggregate.js`
9. `pages/finance-general-ledger.js`
10. `pages/finance-pl-comparative.js`
11. `pages/finance-period-closing.js`
12. `pages/finance-inventory-reconciliation.js`
13. `pages/timeline.js`
14. `pages/orders-state.js`
15. `core/app-runtime.js`
16. `core/data-loader.js`
17. `pages/attendance.js`
18. `core/navigation.js`
19. `pages/tasks-checklist.js`
20. `pages/deadlines.js`
21. `pages/dashboard.js`
22. `core/global-search.js`
23. `pages/user-manager.js`
24. `pages/calculator.js`
25. `pages/database.js`
26. `pages/masters-leads.js`
27. `pages/orders-list.js`
28. `pages/orders-create.js`
29. `pages/orders-detail-modal.js`
30. `pages/orders-item-customer.js`
31. `pages/orders-items-payments.js`
32. `pages/orders-meta.js`
33. `pages/orders-attachments.js`
34. `pages/orders-actions.js`
35. `pages/order-documents.js`
36. `core/header-search.js`
37. `pages/data-dump.js`
38. `pages/material-import-export.js`
39. `pages/settings.js`
40. `pages/pdf-template-defaults.js`
41. `pages/pdf-render-engine.js`
42. `pages/pdf-template-manager.js`
43. `pages/pdf-visual-designer.js`
44. `pages/hero-media-settings.js`
45. `pages/media-tabs.js`
46. `pages/brand-logos.js`
47. `pages/neon-fonts.js`
48. `pages/public-catalog.js`
49. `pages/portfolio.js`
50. `pages/blog.js`
51. `core/media-utils.js`
52. `pages/media.js`
53. `pages/product-photos.js`
54. `core/ui-controls.js`
55. `pages/material-supplier-forms.js`
56. `pages/products.js`
57. `core/app-bootstrap.js`
58. `pages/procurement.js`
59. `pages/payables.js`
60. `pages/finance-keuangan.js`
61. `pages/finance-jurnal-coa.js`
62. `pages/finance-laporan.js`
63. `core/app-init.js`
64. `pages/finance-modals.js`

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
