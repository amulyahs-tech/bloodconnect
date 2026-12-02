const nodemailer = require('nodemailer');
const cron = require('node-cron');
const { getDbClient } = require('../db/client');

let scheduledTask = null;

function parseSenderAddress(rawFrom, fallbackEmail) {
  const value = String(rawFrom || '').trim();
  const match = value.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].replace(/^["']|["']$/g, '').trim() || 'BloodConnect Alerts', email: match[2].trim() };
  }
  if (value.includes('@')) {
    return { name: 'BloodConnect Alerts', email: value };
  }
  return { name: 'BloodConnect Alerts', email: fallbackEmail };
}

function isEmailConfigured() {
  const user = process.env.SMTP_USER || '';
  const smtpReady = Boolean(
    (process.env.SMTP_HOST || user.toLowerCase().endsWith('@gmail.com')) && user && process.env.SMTP_PASS
  );
  return Boolean(
    process.env.GMAIL_WEBHOOK_URL ||
      process.env.BREVO_API_KEY ||
      process.env.RESEND_API_KEY ||
      smtpReady
  );
}

function createMailTransporter() {
  if (process.env.GMAIL_WEBHOOK_URL) {
    const webhookUrl = process.env.GMAIL_WEBHOOK_URL.trim();
    const secret = process.env.GMAIL_WEBHOOK_SECRET ? process.env.GMAIL_WEBHOOK_SECRET.trim() : '';
    return {
      async sendMail({ to, subject, text }) {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to,
            subject,
            text,
            ...(secret ? { secret } : {}),
          }),
        });
        const bodyText = await res.text().catch(() => '');
        if (!res.ok) {
          throw new Error(`Gmail webhook error (${res.status}): ${bodyText || res.statusText}`);
        }
        let parsed = null;
        try {
          parsed = bodyText ? JSON.parse(bodyText) : null;
        } catch {
          throw new Error('Gmail webhook did not return JSON — make sure Apps Script access is set to "Anyone".');
        }
        if (parsed && parsed.ok === false) {
          throw new Error(`Gmail webhook error: ${parsed.error || 'Unknown Apps Script failure'}`);
        }
      },
    };
  }

  if (process.env.BREVO_API_KEY) {
    const apiKey = process.env.BREVO_API_KEY.trim();
    const sender = parseSenderAddress(
      process.env.BREVO_FROM || process.env.SMTP_FROM || process.env.SMTP_USER,
      ''
    );
    return {
      async sendMail({ from, to, subject, text }) {
        const resolvedSender = sender.email ? sender : parseSenderAddress(from, '');
        if (!resolvedSender.email || resolvedSender.email.endsWith('@bloodconnect.app')) {
          throw new Error('Set BREVO_FROM (or SMTP_FROM) to your verified sender email address in Brevo.');
        }
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: resolvedSender,
            to: [{ email: to }],
            subject,
            textContent: text,
          }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          throw new Error(`Brevo API error (${res.status}): ${errText}`);
        }
      },
    };
  }

  if (process.env.RESEND_API_KEY) {
    const apiKey = process.env.RESEND_API_KEY.trim();
    const defaultFrom = process.env.RESEND_FROM || process.env.SMTP_FROM || 'BloodConnect Alerts <onboarding@resend.dev>';
    return {
      async sendMail({ to, subject, text }) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: defaultFrom,
            to: [to],
            subject,
            text,
          }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          throw new Error(`Resend API error (${res.status}): ${errText}`);
        }
      },
    };
  }

  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const host = process.env.SMTP_HOST || (user && user.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : '');

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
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

  if (targetBankId && options.forceTest && !targetsById.has(targetBankId)) {
    const bankRes = await db.execute({
      sql: 'SELECT bank_id, name, city, email, phone FROM blood_banks WHERE bank_id = ?',
      args: [targetBankId],
    });
    if (bankRes.rows.length > 0) {
      const b = bankRes.rows[0];
      targetsById.set(targetBankId, {
        bank_id: Number(b.bank_id),
        name: b.name,
        city: b.city,
        email: b.email,
        phone: b.phone,
        latest_update: null,
        stale_hours: 0,
      });
    }
  }

  const targets = Array.from(targetsById.values());
  const transporter = options.transporter !== undefined ? options.transporter : createMailTransporter();
  const fromAddress =
    process.env.SMTP_FROM ||
    (process.env.SMTP_USER ? `BloodConnect Alerts <${process.env.SMTP_USER}>` : 'BloodConnect Alerts <alerts@bloodconnect.app>');
  const overrideEmail = options.overrideEmail ? String(options.overrideEmail).trim() : '';
  const nowIso = new Date().toISOString();

  const processed = [];

  for (const bank of targets) {
    const recipientEmail = overrideEmail || bank.email;
    const lowGroups = lowByBank.get(bank.bank_id) || [];
    const lowNote = lowGroups.length > 0 ? ` Low/empty stock: ${lowGroups.join(', ')}.` : '';
    const reason =
      bank.stale_hours >= threshold
        ? `stale for ${bank.stale_hours}h${lowNote}`
        : lowGroups.length > 0
          ? `low stock alert (${lowGroups.join(', ')})`
          : 'manual stock alert test';

    const subject = `[BloodConnect] Stock Alert & Update Reminder — ${bank.name}`;
    const body = `Hello ${bank.name} team,\n\nStock alert summary for your blood bank in ${bank.city}: ${reason}.\n\nPlease sign in to the BloodConnect Admin Dashboard to review and update your current blood unit counts.\n\nThank you,\nBloodConnect Network`;

    let status = 'simulated';
    let message = `Stock alert reminder queued for ${recipientEmail} (${reason})`;

    if (transporter) {
      try {
        await transporter.sendMail({
          from: fromAddress,
          to: recipientEmail,
          subject,
          text: body,
        });
        status = 'sent';
        message = `Stock alert email sent to ${recipientEmail} (${reason})`;
      } catch (err) {
        status = 'failed';
        message = `SMTP error for ${recipientEmail}: ${err.message}`;
      }
    }

    await db.execute({
      sql: `INSERT INTO reminder_logs (bank_id, email, stale_hours, status, message, sent_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [bank.bank_id, recipientEmail, bank.stale_hours, status, message, nowIso],
    });

    processed.push({
      bank_id: bank.bank_id,
      name: bank.name,
      city: bank.city,
      email: recipientEmail,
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
    sentCount: processed.filter((p) => p.status === 'sent').length,
    simulatedCount: processed.filter((p) => p.status === 'simulated').length,
    failedCount: processed.filter((p) => p.status === 'failed').length,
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
  isEmailConfigured,
  createMailTransporter,
  findStaleBanks,
  findLowStockAlerts,
  processReminders,
  startReminderScheduler,
  stopReminderScheduler,
};
