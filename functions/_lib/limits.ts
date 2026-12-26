// Fixed-window rate limits stored in D1.
import { DAY, HttpError, now } from './app';
import { sha256 } from './crypto';

/** Counts one hit for `key`; throws 429 once more than `max` hits fall into the window. */
export async function limit(db: D1Database, key: string, max: number, windowMs: number): Promise<void> {
  const t = now();
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start <= ?2 - ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ?2 - ?3 THEN ?2 ELSE window_start END
       RETURNING count`,
    )
    .bind(await sha256(key), t, windowMs) // hashed: keys can hold IP and mail addresses
    .first<{ count: number }>();
  if ((row?.count ?? 0) > max) throw new HttpError(429, 'rate_limited');
}

/** Drops counters whose window is long over (no window is longer than a day). */
export const purgeLimits = (db: D1Database) => db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now() - 2 * DAY);
