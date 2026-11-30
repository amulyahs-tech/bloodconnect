const nodemailer = require('nodemailer');
const cron = require('node-cron');
const { getDbClient } = require('../db/client');

let scheduledTask = null;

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

async function processReminders(db = getDbClient(), options = {}) {
  const threshold = Number(options.staleHoursThreshold ?? process.env.STALE_HOURS_THRESHOLD ?? 24);
  const staleBanks = await findStaleBanks(db, threshold);
  const transporter = options.transporter !== undefined ? options.transporter : createMailTransporter();
  const fromAddress = process.env.SMTP_FROM || 'BloodConnect Alerts <alerts@bloodconnect.app>';
  const nowIso = new Date().toISOString();

  const processed = [];

  for (const bank of staleBanks) {
    const subject = `[BloodConnect] Inventory Update Reminder — ${bank.name}`;
    const body = `Hello ${bank.name} team,\n\nYour recorded blood stock inventory in ${bank.city} has not been updated for ${bank.stale_hours} hours (last update: ${bank.latest_update || 'Never'}).\n\nPlease open the BloodConnect app or Admin Dashboard (no login required) and update your current blood unit counts.\n\nThank you,\nBloodConnect Network`;

    let status = 'simulated';
    let message = `Simulated email reminder queued (SMTP not configured) — stale for ${bank.stale_hours}h`;

    if (transporter) {
      try {
        await transporter.sendMail({
          from: fromAddress,
          to: bank.email,
          subject,
          text: body,
        });
        status = 'sent';
        message = `Reminder email sent to ${bank.email} — stale for ${bank.stale_hours}h`;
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
      status,
      message,
      sent_at: nowIso,
    });
  }

  return {
    checkedAt: nowIso,
    thresholdHours: threshold,
    staleCount: staleBanks.length,
    remindersProcessed: processed.length,
    smtpConfigured: Boolean(transporter),
    results: processed,
  };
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
}

module.exports = {
  findStaleBanks,
  processReminders,
  startReminderScheduler,
  stopReminderScheduler,
};
