ALTER TABLE staff_tasks
  ADD COLUMN IF NOT EXISTS trello_checklist_id TEXT,
  ADD COLUMN IF NOT EXISTS trello_item_id      TEXT;;
