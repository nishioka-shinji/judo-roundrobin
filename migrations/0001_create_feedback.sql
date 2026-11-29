CREATE TABLE feedback (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  screen TEXT NOT NULL DEFAULT '' CHECK (screen IN ('', 'TOP画面', '試合表画面', '試合入力画面', 'その他')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000)
);

CREATE INDEX feedback_created_at ON feedback (created_at);
