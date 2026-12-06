/**
 * SYNC – Database Initialization
 *
 * Opens (or creates) the SQLite database file and provisions all tables.
 * This module exports a singleton `getDatabase()` function that returns
 * the initialized database instance.
 *
 * Usage:
 *   import { getDatabase } from '@/db/database';
 *   const db = await getDatabase();
 *   await db.execAsync('SELECT 1');
 *
 * Design decisions:
 * - WAL mode: enabled on native platforms for concurrent read performance.
 * - Foreign keys: enabled explicitly (SQLite disables them by default).
 * - Singleton promise pattern: prevents concurrent open calls from colliding
 *   on web OPFS (Origin Private File System) handles.
 * - Multi-tab OPFS resilience: on web, if an access handle is locked by another
 *   tab, gracefully falls back to an in-memory database (:memory:) for the session.
 */

import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import {
  ALL_SCHEMA_STATEMENTS,
  CREATE_RELAY_QUEUE_TABLE,
  CREATE_RELAY_QUEUE_INDEXES,
  CREATE_RELAY_PEER_STATE_TABLE,
  CREATE_RELAY_PEER_STATE_INDEXES,
  CREATE_HELP_REQUESTS_TABLE,
  CREATE_HELP_REQUESTS_INDEXES,
  CREATE_RESOURCES_TABLE,
  CREATE_RESOURCES_INDEXES,
  CREATE_MESH_EVENT_LOGS_TABLE,
  CREATE_MESH_EVENT_LOGS_INDEXES,
  CREATE_SYNC_STATE_TABLE,
} from './schema';

const DATABASE_NAME = 'sync.db';
export const CURRENT_SCHEMA_VERSION = 6;

let dbInstance: SQLite.SQLiteDatabase | null = null;
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export interface DatabaseMigration {
  version: number;
  statements: readonly string[];
}

export const MIGRATIONS: readonly DatabaseMigration[] = [
  {
    version: 1,
    statements: ALL_SCHEMA_STATEMENTS,
  },
  {
    version: 2,
    statements: [
      CREATE_RELAY_QUEUE_TABLE,
      ...CREATE_RELAY_QUEUE_INDEXES,
      CREATE_RELAY_PEER_STATE_TABLE,
      ...CREATE_RELAY_PEER_STATE_INDEXES,
    ],
  },
  {
    version: 3,
    statements: [
      `ALTER TABLE incidents ADD COLUMN updated_by TEXT;`,
      CREATE_HELP_REQUESTS_TABLE,
      ...CREATE_HELP_REQUESTS_INDEXES,
      CREATE_RESOURCES_TABLE,
      ...CREATE_RESOURCES_INDEXES,
    ],
  },
  {
    version: 4,
    statements: [
      `ALTER TABLE sync_queue ADD COLUMN next_retry_at TEXT;`,
      `ALTER TABLE sync_queue ADD COLUMN last_error TEXT;`,
    ],
  },
  {
    version: 5,
    statements: [
      CREATE_MESH_EVENT_LOGS_TABLE,
      ...CREATE_MESH_EVENT_LOGS_INDEXES,
    ],
  },
  {
    version: 6,
    statements: [
      `ALTER TABLE incidents ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE messages ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;`,
      CREATE_SYNC_STATE_TABLE,
    ],
  },
];

async function initDatabase(db: SQLite.SQLiteDatabase): Promise<void> {
  // Enable Write-Ahead Logging on native platforms for concurrent reads
  if (Platform.OS !== 'web') {
    await db.execAsync('PRAGMA journal_mode = WAL;');
  }

  // Enable foreign key enforcement (disabled by default in SQLite)
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion === 0) {
    // Fresh or pre-migration database: apply full idempotent schema and jump to latest version
    await db.withTransactionAsync(async () => {
      for (const statement of ALL_SCHEMA_STATEMENTS) {
        await db.execAsync(statement);
      }
      await db.execAsync(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    });
    return;
  }

  for (const migration of MIGRATIONS) {
    if (migration.version > currentVersion) {
      await db.withTransactionAsync(async () => {
        for (const statement of migration.statements) {
          await db.execAsync(statement);
        }
        await db.execAsync(`PRAGMA user_version = ${migration.version};`);
      });
    }
  }
}

/**
 * Returns the initialized SQLite database instance.
 * Uses a single in-flight promise to prevent concurrent open calls.
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance !== null) {
    return Promise.resolve(dbInstance);
  }

  if (dbPromise !== null) {
    return dbPromise;
  }

  dbPromise = (async () => {
    try {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await initDatabase(db);
      dbInstance = db;
      return db;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);

      // On web, if OPFS access handle is locked by another browser tab or stale handle,
      // fallback to in-memory SQLite so development & browsing can proceed seamlessly.
      if (Platform.OS === 'web' && (errMsg.includes('Access Handle') || errMsg.includes('NoModificationAllowedError'))) {
        console.warn(
          '[SYNC] Web OPFS database locked by another open tab. Falling back to in-memory SQLite (:memory:) for this session.'
        );
        try {
          const memDb = await SQLite.openDatabaseAsync(':memory:');
          await initDatabase(memDb);
          dbInstance = memDb;
          return memDb;
        } catch (fallbackErr) {
          dbPromise = null;
          throw fallbackErr;
        }
      }

      dbPromise = null;
      throw err;
    }
  })();

  return dbPromise;
}

/**
 * Closes the database connection and clears the singleton.
 * Call this during application teardown or in tests between runs.
 */
export async function closeDatabase(): Promise<void> {
  if (dbInstance !== null) {
    await dbInstance.closeAsync();
    dbInstance = null;
    dbPromise = null;
  }
}
