CREATE TABLE feedback_new (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  screen TEXT NOT NULL DEFAULT '' CHECK (screen IN ('', 'TOP画面', '試合表画面', '試合入力画面', 'その他', 'メニュー画面', '団体戦作成画面', '団体戦試合表画面', '団体戦試合入力画面', '選手登録画面')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000)
);

INSERT INTO feedback_new (id, created_at, screen, body)
SELECT id, created_at, screen, body FROM feedback;

DROP TABLE feedback;

ALTER TABLE feedback_new RENAME TO feedback;

CREATE INDEX feedback_created_at ON feedback (created_at);
