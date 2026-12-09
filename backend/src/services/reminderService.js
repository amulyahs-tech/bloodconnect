const nodemailer = require('nodemailer');
const cron = require('node-cron');
const { getDbClient } = require('../db/client');
const { getFreshnessStatus } = require('../utils/freshness');

let scheduledTask = null;
let freshnessTask = null;
let lastFreshnessAudit = null;

function createMailTransporter() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
  });
}

async function findStaleBanks(db = getDbClient(), staleHoursThreshold = Number(process.env.STALE_HOURS_THRESHOLD || 24)) {
  const result = await db.execute(`
    SELECT
      b.bank_id,
      b.name,
      b.city,
      b.email,
      b.phone,
      MAX(i.last_update_timestamp) AS latest_update
    FROM blood_banks b
    LEFT JOIN inventory i ON b.bank_id = i.bank_id
    GROUP BY b.bank_id
    ORDER BY latest_update ASC
  `);

  const nowMs = Date.now();
  const staleBanks = [];

  for (const row of result.rows) {
    const latestMs = row.latest_update ? new Date(row.latest_update).getTime() : 0;
    const staleHours = latestMs > 0 ? Math.max(0, (nowMs - latestMs) / (1000 * 60 * 60)) : 9999;

    if (staleHours >= staleHoursThreshold) {
      staleBanks.push({
        bank_id: Number(row.bank_id),
        name: row.name,
        city: row.city,
        email: row.email,
        phone: row.phone,
        latest_update: row.latest_update || null,
        stale_hours: Number(staleHours.toFixed(1)),
      });
    }
  }

  return staleBanks;
}

async function findLowStockAlerts(db = getDbClient(), lowUnitsThreshold = Number(process.env.LOW_UNITS_THRESHOLD || 4), bankId = null) {
  const args = [lowUnitsThreshold];
  let bankWhere = '';
  if (bankId) {
    bankWhere = 'AND b.bank_id = ?';
    args.push(Number(bankId));
  }

  const res = await db.execute({
    sql: `
      SELECT
        b.bank_id,
        b.name AS bank_name,
        b.city,
        b.email,
        b.phone,
        i.blood_group,
        i.available_units,
        i.last_update_timestamp
      FROM inventory i
      INNER JOIN blood_banks b ON i.bank_id = b.bank_id
      WHERE i.available_units <= ? ${bankWhere}
      ORDER BY i.available_units ASC, b.name ASC
    `,
    args,
  });

  return res.rows.map((r) => ({
    bank_id: Number(r.bank_id),
    bank_name: r.bank_name,
    city: r.city,
    email: r.email,
    phone: r.phone,
    blood_group: r.blood_group,
    available_units: Number(r.available_units),
    last_update_timestamp: r.last_update_timestamp,
  }));
}

async function processReminders(db = getDbClient(), options = {}) {
  const threshold = Number(options.staleHoursThreshold ?? process.env.STALE_HOURS_THRESHOLD ?? 24);
  const lowUnitsThreshold = Number(options.lowUnitsThreshold ?? process.env.LOW_UNITS_THRESHOLD ?? 4);
  const targetBankId = options.bankId ? Number(options.bankId) : null;

  let staleBanks = await findStaleBanks(db, threshold);
  if (targetBankId) {
    staleBanks = staleBanks.filter((b) => b.bank_id === targetBankId);
  }

  const lowStockRows = await findLowStockAlerts(db, lowUnitsThreshold, targetBankId);
  const lowByBank = new Map();
  for (const row of lowStockRows) {
    if (!lowByBank.has(row.bank_id)) {
      lowByBank.set(row.bank_id, []);
    }
    lowByBank.get(row.bank_id).push(`${row.blood_group}:${row.available_units}`);
  }

  // Also include banks that only have low-stock alerts if includeLowStock is enabled
  const targetsById = new Map(staleBanks.map((b) => [b.bank_id, b]));
  if (options.includeLowStock !== false) {
    for (const row of lowStockRows) {
      if (!targetsById.has(row.bank_id)) {
        targetsById.set(row.bank_id, {
          bank_id: row.bank_id,
          name: row.bank_name,
          city: row.city,
          email: row.email,
          phone: row.phone,
          latest_update: row.last_update_timestamp,
          stale_hours: 0,
        });
      }
    }
  }

  const targets = Array.from(targetsById.values());
  const transporter = options.transporter !== undefined ? options.transporter : createMailTransporter();
  const fromAddress = process.env.SMTP_FROM || 'BloodConnect Alerts <alerts@bloodconnect.app>';
  const nowIso = new Date().toISOString();

  const processed = [];

  for (const bank of targets) {
    const lowGroups = lowByBank.get(bank.bank_id) || [];
    const lowNote = lowGroups.length > 0 ? ` Low/empty stock: ${lowGroups.join(', ')}.` : '';
    const reason =
      bank.stale_hours >= threshold
        ? `stale for ${bank.stale_hours}h${lowNote}`
        : `low stock alert (${lowGroups.join(', ')})`;

    const subject = `[BloodConnect] Stock Alert & Update Reminder — ${bank.name}`;
    const body = `Hello ${bank.name} team,\n\nStock alert summary for your blood bank in ${bank.city}: ${reason}.\n\nPlease sign in to the BloodConnect Admin Dashboard to review and update your current blood unit counts.\n\nThank you,\nBloodConnect Network`;

    let status = 'simulated';
    let message = `Stock alert reminder queued (${reason})`;

    if (transporter) {
      try {
        await transporter.sendMail({
          from: fromAddress,
          to: bank.email,
          subject,
          text: body,
        });
        status = 'sent';
        message = `Stock alert email sent to ${bank.email} (${reason})`;
      } catch (err) {
        status = 'failed';
        message = `SMTP error for ${bank.email}: ${err.message}`;
      }
    }

    await db.execute({
      sql: `INSERT INTO reminder_logs (bank_id, email, stale_hours, status, message, sent_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [bank.bank_id, bank.email, bank.stale_hours, status, message, nowIso],
    });

    processed.push({
      bank_id: bank.bank_id,
      name: bank.name,
      city: bank.city,
      email: bank.email,
      stale_hours: bank.stale_hours,
      low_stock_groups: lowGroups,
      status,
      message,
      sent_at: nowIso,
    });
  }

  return {
    checkedAt: nowIso,
    thresholdHours: threshold,
    lowUnitsThreshold,
    staleCount: staleBanks.length,
    lowStockCount: lowStockRows.length,
    remindersProcessed: processed.length,
    smtpConfigured: Boolean(transporter),
    results: processed,
  };
}

async function runFreshnessAudit(db = getDbClient()) {
  const threshold = Number(process.env.STALE_HOURS_THRESHOLD || 48);
  const lowUnitsThreshold = Number(process.env.LOW_UNITS_THRESHOLD || 4);
  const invRes = await db.execute('SELECT last_update_timestamp, available_units FROM inventory');
  const nowMs = Date.now();
  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  let lowStockCount = 0;

  for (const row of invRes.rows) {
    const status = getFreshnessStatus(row.last_update_timestamp, nowMs);
    if (status.level === 'green') greenCount += 1;
    else if (status.level === 'yellow') yellowCount += 1;
    else redCount += 1;

    if (Number(row.available_units || 0) <= lowUnitsThreshold) {
      lowStockCount += 1;
    }
  }

  const staleBanks = await findStaleBanks(db, threshold);
  lastFreshnessAudit = {
    checkedAt: new Date(nowMs).toISOString(),
    intervalMinutes: 30,
    cronExpression: process.env.FRESHNESS_CRON || '*/30 * * * *',
    totalRecords: invRes.rows.length,
    greenCount,
    yellowCount,
    redCount,
    staleBanksCount: staleBanks.length,
    lowStockCount,
  };
  return lastFreshnessAudit;
}

function getLastFreshnessAudit() {
  return lastFreshnessAudit;
}

function startReminderScheduler(db = getDbClient()) {
  if (process.env.ENABLE_CRON === 'false' || process.env.NODE_ENV === 'test') {
    return null;
  }

  const expression = process.env.REMINDER_CRON || '0 */6 * * *';
  if (!cron.validate(expression)) {
    console.warn(`Invalid REMINDER_CRON expression "${expression}", skipping scheduler.`);
    return null;
  }

  if (scheduledTask) {
    scheduledTask.stop();
  }
  if (freshnessTask) {
    freshnessTask.stop();
  }

  runFreshnessAudit(db).catch(() => {});

  const freshnessExpr = process.env.FRESHNESS_CRON || '*/30 * * * *';
  if (cron.validate(freshnessExpr)) {
    freshnessTask = cron.schedule(freshnessExpr, async () => {
      try {
        const audit = await runFreshnessAudit(db);
        console.log(
          `[Freshness Cron] Verified at ${audit.checkedAt}: green=${audit.greenCount}, yellow=${audit.yellowCount}, red=${audit.redCount}`
        );
      } catch (err) {
        console.error('[Freshness Cron] Failed:', err.message);
      }
    });
  }

  scheduledTask = cron.schedule(expression, async () => {
    try {
      const summary = await processReminders(db);
      console.log(`[Reminder Cron] Checked at ${summary.checkedAt}: ${summary.remindersProcessed} reminder(s) logged.`);
    } catch (err) {
      console.error('[Reminder Cron] Failed:', err.message);
    }
  });

  return scheduledTask;
}

function stopReminderScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
  if (freshnessTask) {
    freshnessTask.stop();
    freshnessTask = null;
  }
}

module.exports = {
  findStaleBanks,
  findLowStockAlerts,
  processReminders,
  runFreshnessAudit,
  getLastFreshnessAudit,
  startReminderScheduler,
  stopReminderScheduler,
};
