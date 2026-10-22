export function getTrelloStatusConfig(env, status) {
  const s = String(status || '');
  const designBoard = env.TRELLO_BOARD_NAME_DESIGN || env.TRELLO_BOARD_NAME || null;
  const productionBoard = env.TRELLO_BOARD_NAME_PRODUCTION || env.TRELLO_BOARD_NAME || null;
  const cfg = {
    draft: { boardName: designBoard, listName: env.TRELLO_LIST_BRIEF || 'Brief' },
    negotiation: { boardName: designBoard, listName: env.TRELLO_LIST_NEGOTIATION || 'Negosiasi' },
    confirmed: { boardName: designBoard, listName: env.TRELLO_LIST_BRIEF || 'Brief' },
    design_in_progress: { boardName: designBoard, listName: env.TRELLO_LIST_ON_PROGRESS || 'On Progress' },
    design_review: { boardName: designBoard, listName: env.TRELLO_LIST_ON_PROGRESS || 'On Progress' },
    revision_requested: { boardName: designBoard, listName: env.TRELLO_LIST_DROP || 'Drop' },
    ready_for_production: { boardName: designBoard, listName: env.TRELLO_LIST_DONE_DESIGN || 'Done' },
    // Siap dirakit (cutting selesai / tanpa cutting): pindah ke papan produksi, sama dengan
    // in_production dulu. TRELLO_LIST_ASSEMBLY memisahnya ke list rakit kalau dibuat.
    ready_for_assembly: { boardName: productionBoard, listName: env.TRELLO_LIST_ASSEMBLY || env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    in_production: { boardName: productionBoard, listName: env.TRELLO_LIST_ASSEMBLY || env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    production_done: { boardName: productionBoard, listName: env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    handover_pending: { boardName: productionBoard, listName: env.TRELLO_LIST_HANDOVER || env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    picked_up: { boardName: productionBoard, listName: env.TRELLO_LIST_HANDOVER_DONE || env.TRELLO_LIST_HANDOVER || env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    installation_scheduled: { boardName: productionBoard, listName: env.TRELLO_LIST_INSTALLATION || env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    installation_done: { boardName: productionBoard, listName: env.TRELLO_LIST_INSTALLATION_DONE || env.TRELLO_LIST_INSTALLATION || env.TRELLO_LIST_CUTTING || 'Cutting Order List' },
    done: { boardName: productionBoard, listName: null, archive: true },
  };
  return cfg[s] || null;
}

