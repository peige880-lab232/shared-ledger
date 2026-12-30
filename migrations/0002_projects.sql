-- Run once on the ledger DB after payers_json and shares_json are present.
CREATE TABLE ledger_projects (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL COLLATE NOCASE,
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  budget REAL,
  defaults_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  UNIQUE(group_id,name)
);
ALTER TABLE expenses ADD COLUMN project_id TEXT;
ALTER TABLE expenses ADD COLUMN spent_on TEXT;
ALTER TABLE expenses ADD COLUMN split_equal INTEGER;
ALTER TABLE expenses ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS ledger_expense_project ON expenses(group_id,project_id);
