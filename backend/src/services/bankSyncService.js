const cron = require('node-cron');
const { getDbClient } = require('../db/client');
const { BLOOD_GROUPS } = require('../db/schema');

let bankSyncTask = null;

/**
 * Applies verified stock updates or relative deltas (+/- bags added/removed)
 * for a single blood bank, resetting last_update_timestamp so freshness becomes green.
 */
async function applyBankStockUpdates(db = getDbClient(), bankId, updates = [], source = 'bank-sync') {
  const numericBankId = Number(bankId);
  if (!Number.isInteger(numericBankId) || numericBankId < 1) {
    throw new Error('Valid bankId is required.');
  }
  if (!Array.isArray(updates) || updates.length === 0) {
    throw new Error('At least one blood group update is required.');
  }

  const bankCheck = await db.execute({
    sql: 'SELECT bank_id, name, city FROM blood_banks WHERE bank_id = ?',
    args: [numericBankId],
  });
  if (bankCheck.rows.length === 0) {
    const err = new Error('Blood bank not found');
    err.status = 404;
    throw err;
  }

  const currentRes = await db.execute({
    sql: 'SELECT blood_group, available_units FROM inventory WHERE bank_id = ?',
    args: [numericBankId],
  });
  const currentByGroup = new Map(
    currentRes.rows.map((r) => [r.blood_group, Number(r.available_units || 0)])
  );

  const nowIso = new Date().toISOString();
  const statements = [];
  const applied = [];

  for (const entry of updates) {
    const group = String(entry?.blood_group || '').trim();
    if (!BLOOD_GROUPS.includes(group)) {
      const err = new Error(`Invalid blood group: ${group}`);
      err.status = 400;
      throw err;
    }

    const previousUnits = currentByGroup.get(group) ?? 0;
    let nextUnits;
    if (entry.delta !== undefined && entry.delta !== null) {
      const deltaNum = Number(entry.delta);
      if (!Number.isInteger(deltaNum)) {
        const err = new Error(`Invalid integer delta for ${group}`);
        err.status = 400;
        throw err;
      }
      nextUnits = Math.max(0, Math.min(10000, previousUnits + deltaNum));
    } else if (entry.available_units !== undefined && entry.available_units !== null) {
      const absNum = Number(entry.available_units);
      if (!Number.isInteger(absNum) || absNum < 0 || absNum > 10000) {
        const err = new Error(`Invalid available_units for ${group}`);
        err.status = 400;
        throw err;
      }
      nextUnits = absNum;
    } else {
      const err = new Error(`Provide either available_units or delta for ${group}`);
      err.status = 400;
      throw err;
    }

    statements.push({
      sql: `INSERT INTO inventory (bank_id, blood_group, available_units, last_update_timestamp)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(bank_id, blood_group) DO UPDATE SET
              available_units = excluded.available_units,
              last_update_timestamp = excluded.last_update_timestamp`,
      args: [numericBankId, group, nextUnits, nowIso],
    });
    currentByGroup.set(group, nextUnits);
    applied.push({
      blood_group: group,
      previous_units: previousUnits,
      available_units: nextUnits,
    });
  }

  await db.batch(statements, 'write');

  return {
    bank_id: numericBankId,
    bank_name: bankCheck.rows[0].name,
    city: bankCheck.rows[0].city,
    source: String(source || 'bank-sync'),
    syncedAt: nowIso,
    updatedGroups: applied,
  };
}

/**
 * Pulls automated stock JSON feeds from registered hospital/blood-bank endpoints
 * every 30 minutes and updates only each feed's own blood bank inventory.
 */
async function syncConfiguredBankFeeds(db = getDbClient()) {
  const feedsRes = await db.execute(
    'SELECT feed_id, bank_id, feed_url, api_key FROM bank_sync_feeds WHERE enabled = 1 ORDER BY bank_id ASC'
  );
  const nowIso = new Date().toISOString();
  const results = [];

  for (const feed of feedsRes.rows) {
    const bankId = Number(feed.bank_id);
    try {
      const headers = { Accept: 'application/json' };
      if (feed.api_key) {
        headers.Authorization = `Bearer ${feed.api_key}`;
      }
      const res = await fetch(feed.feed_url, { headers });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = await res.json();
      const rawUpdates = Array.isArray(payload) ? payload : payload?.updates || payload?.inventory || [];
      const summary = await applyBankStockUpdates(db, bankId, rawUpdates, 'bank-feed-30m');
      await db.execute({
        sql: `UPDATE bank_sync_feeds
              SET last_synced_at = ?, last_status = 'synced', last_message = ?
              WHERE bank_id = ?`,
        args: [nowIso, `Synced ${summary.updatedGroups.length} group(s)`, bankId],
      });
      results.push({ bank_id: bankId, status: 'synced', updatedCount: summary.updatedGroups.length });
    } catch (err) {
      await db.execute({
        sql: `UPDATE bank_sync_feeds
              SET last_synced_at = ?, last_status = 'error', last_message = ?
              WHERE bank_id = ?`,
        args: [nowIso, err.message, bankId],
      });
      results.push({ bank_id: bankId, status: 'error', error: err.message });
    }
  }

  return {
    checkedAt: nowIso,
    intervalMinutes: 30,
    cronExpression: process.env.BANK_SYNC_CRON || '*/30 * * * *',
    feedsProcessed: results.length,
    results,
  };
}

function startBankSyncScheduler(db = getDbClient()) {
  if (process.env.ENABLE_CRON === 'false' || process.env.NODE_ENV === 'test') {
    return null;
  }

  const expression = process.env.BANK_SYNC_CRON || '*/30 * * * *';
  if (!cron.validate(expression)) {
    console.warn(`Invalid BANK_SYNC_CRON expression "${expression}", skipping bank sync scheduler.`);
    return null;
  }

  if (bankSyncTask) {
    bankSyncTask.stop();
  }

  bankSyncTask = cron.schedule(expression, async () => {
    try {
      const summary = await syncConfiguredBankFeeds(db);
      if (summary.feedsProcessed > 0) {
        console.log(`[Bank Sync Cron] Synced ${summary.feedsProcessed} bank feed(s) at ${summary.checkedAt}.`);
      }
    } catch (err) {
      console.error('[Bank Sync Cron] Failed:', err.message);
    }
  });

  return bankSyncTask;
}

function stopBankSyncScheduler() {
  if (bankSyncTask) {
    bankSyncTask.stop();
    bankSyncTask = null;
  }
}

module.exports = {
  applyBankStockUpdates,
  syncConfiguredBankFeeds,
  startBankSyncScheduler,
  stopBankSyncScheduler,
};
