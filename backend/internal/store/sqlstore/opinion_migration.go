package sqlstore

import (
	"context"
	"database/sql"
)

// No submitter identifier is stored for anonymous letters. Retry associations
// deliberately live only in the serving process, never in this table.
func OpinionLetterMigration() Migration {
	return Migration{Version: 23, Name: "private community opinion letters", Apply: func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS opinion_letters (
   id VARCHAR(64) PRIMARY KEY, submitted_at VARCHAR(32) NOT NULL,
   category VARCHAR(32) NOT NULL, title VARCHAR(480) NOT NULL, content TEXT NOT NULL,
   identity_mode VARCHAR(16) NOT NULL, user_id BIGINT NULL, account_name VARCHAR(255) NULL,
   club_name VARCHAR(480) NOT NULL, contact VARCHAR(480) NOT NULL,
   status VARCHAR(32) NOT NULL DEFAULT 'pending', internal_note TEXT NOT NULL,
   updated_at VARCHAR(32) NOT NULL,
   CHECK (identity_mode IN ('anonymous','signed')),
   CHECK (identity_mode <> 'anonymous' OR (user_id IS NULL AND account_name IS NULL))
  )`)
		return err
	}}
}
