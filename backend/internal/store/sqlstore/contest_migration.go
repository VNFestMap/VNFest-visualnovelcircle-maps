package sqlstore

import (
	"context"
	"database/sql"
)

// ContestMigration is additive. It does not read or write retired vote tables.
func ContestMigration(db ...*DB) Migration {
	return Migration{Version: 24, Name: "independent contests v1", Apply: func(ctx context.Context, tx *sql.Tx) error {
		queries := []string{
			`CREATE TABLE IF NOT EXISTS contest_stages (event_id VARCHAR(64) NOT NULL,id VARCHAR(64) NOT NULL,payload LONGTEXT NOT NULL,PRIMARY KEY(event_id,id))`,
			`CREATE TABLE IF NOT EXISTS contest_entries (event_id VARCHAR(64) NOT NULL,id VARCHAR(64) NOT NULL,payload LONGTEXT NOT NULL,PRIMARY KEY(event_id,id))`,
			`CREATE TABLE IF NOT EXISTS contest_sources (event_id VARCHAR(64) NOT NULL,provider VARCHAR(32) NOT NULL,source_id VARCHAR(64) NOT NULL,entry_id VARCHAR(64) NOT NULL,PRIMARY KEY(event_id,provider,source_id))`,
			`CREATE TABLE IF NOT EXISTS contest_units (event_id VARCHAR(64) NOT NULL,id VARCHAR(64) NOT NULL,stage_id VARCHAR(64) NOT NULL,payload LONGTEXT NOT NULL,PRIMARY KEY(event_id,id))`,
			`CREATE TABLE IF NOT EXISTS contest_results (event_id VARCHAR(64) NOT NULL,stage_id VARCHAR(64) NOT NULL,unit_id VARCHAR(64) NOT NULL,payload LONGTEXT NOT NULL,PRIMARY KEY(event_id,stage_id,unit_id))`,
			`CREATE TABLE IF NOT EXISTS contest_events (id VARCHAR(64) PRIMARY KEY,slug VARCHAR(100) NOT NULL UNIQUE,club_id BIGINT NOT NULL,country VARCHAR(16) NOT NULL,kind VARCHAR(16) NOT NULL,status VARCHAR(24) NOT NULL,version BIGINT NOT NULL,payload LONGTEXT NOT NULL)`,
			`CREATE TABLE IF NOT EXISTS contest_participants (event_id VARCHAR(64) NOT NULL,actor VARCHAR(80) NOT NULL,kind VARCHAR(16) NOT NULL,created_at BIGINT NOT NULL,PRIMARY KEY(event_id,actor))`,
			`CREATE TABLE IF NOT EXISTS contest_codes (id VARCHAR(64) PRIMARY KEY,event_id VARCHAR(64) NOT NULL,digest VARCHAR(64) NOT NULL UNIQUE,bound_actor VARCHAR(80) NOT NULL,expires_at BIGINT NOT NULL,revoked INTEGER NOT NULL DEFAULT 0)`,
			`CREATE TABLE IF NOT EXISTS contest_ballots (event_id VARCHAR(64) NOT NULL,stage_id VARCHAR(64) NOT NULL,unit_id VARCHAR(64) NOT NULL,actor VARCHAR(80) NOT NULL,version INTEGER NOT NULL,payload LONGTEXT NOT NULL,PRIMARY KEY(event_id,stage_id,unit_id,actor))`,
			`CREATE TABLE IF NOT EXISTS contest_snapshots (event_id VARCHAR(64) NOT NULL,version BIGINT NOT NULL,payload LONGTEXT NOT NULL,created_at BIGINT NOT NULL,PRIMARY KEY(event_id,version))`,
			`CREATE TABLE IF NOT EXISTS contest_operations (id VARCHAR(64) PRIMARY KEY,event_id VARCHAR(64) NOT NULL,actor VARCHAR(80) NOT NULL,action VARCHAR(32) NOT NULL,reason TEXT NOT NULL,created_at BIGINT NOT NULL,public INTEGER NOT NULL,version BIGINT NOT NULL)`,
		}
		for _, q := range queries {
			if len(db) > 0 && db[0] != nil && db[0].Driver == "mysql" {
				q += " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
			}
			if _, err := tx.ExecContext(ctx, q); err != nil {
				return err
			}
		}
		return nil
	}}
}
