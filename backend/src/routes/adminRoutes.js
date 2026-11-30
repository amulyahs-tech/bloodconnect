const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { getDbClient } = require('../db/client');
const { BLOOD_GROUPS } = require('../db/schema');
const { findStaleBanks, processReminders } = require('../services/reminderService');
const { getFreshnessStatus } = require('../utils/freshness');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: 'Invalid request parameters', details: errors.array() });
  }
  return next();
}

function createAdminRouter(dbProvider = getDbClient) {
  const router = express.Router();

  // Zero-login convenience: return bank list or selected bank inventory without requiring JWT
  router.get(
    '/admin/inventory',
    [query('bankId').optional().isInt({ min: 1 }).toInt()],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const bankId = req.query.bankId || 1;

        const bankRes = await db.execute({
          sql: 'SELECT * FROM blood_banks WHERE bank_id = ?',
          args: [bankId],
        });

        if (bankRes.rows.length === 0) {
          return res.status(404).json({ error: 'Blood bank not found' });
        }

        const invRes = await db.execute({
          sql: `
            SELECT inventory_id, bank_id, blood_group, available_units, last_update_timestamp
            FROM inventory
            WHERE bank_id = ?
          `,
          args: [bankId],
        });

        const order = new Map(BLOOD_GROUPS.map((g, idx) => [g, idx]));
        const inventory = invRes.rows
          .map((r) => ({
            inventory_id: Number(r.inventory_id),
            bank_id: Number(r.bank_id),
            blood_group: r.blood_group,
            available_units: Number(r.available_units),
            last_update_timestamp: r.last_update_timestamp,
            freshness: getFreshnessStatus(r.last_update_timestamp),
          }))
          .sort((a, b) => (order.get(a.blood_group) ?? 99) - (order.get(b.blood_group) ?? 99));

        const b = bankRes.rows[0];
        return res.json({
          mode: 'zero-login',
          bank: {
            bank_id: Number(b.bank_id),
            name: b.name,
            city: b.city,
            state: b.state,
            address: b.address,
            phone: b.phone,
            email: b.email,
          },
          inventory,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  // Zero-login inventory update for any selected bank
  router.put(
    '/admin/inventory/:bloodGroup',
    [
      param('bloodGroup')
        .isString()
        .custom((val) => BLOOD_GROUPS.includes(decodeURIComponent(val))),
      body('bankId').isInt({ min: 1 }).toInt(),
      body('available_units').isInt({ min: 0, max: 10000 }).toInt(),
    ],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const bloodGroup = decodeURIComponent(req.params.bloodGroup);
        const bankId = req.body.bankId;
        const availableUnits = req.body.available_units;
        const nowIso = new Date().toISOString();

        const bankCheck = await db.execute({
          sql: 'SELECT bank_id, name FROM blood_banks WHERE bank_id = ?',
          args: [bankId],
        });

        if (bankCheck.rows.length === 0) {
          return res.status(404).json({ error: 'Blood bank not found' });
        }

        const existing = await db.execute({
          sql: 'SELECT inventory_id FROM inventory WHERE bank_id = ? AND blood_group = ?',
          args: [bankId, bloodGroup],
        });

        if (existing.rows.length === 0) {
          await db.execute({
            sql: `INSERT INTO inventory (bank_id, blood_group, available_units, last_update_timestamp)
                  VALUES (?, ?, ?, ?)`,
            args: [bankId, bloodGroup, availableUnits, nowIso],
          });
        } else {
          await db.execute({
            sql: `UPDATE inventory
                  SET available_units = ?, last_update_timestamp = ?
                  WHERE bank_id = ? AND blood_group = ?`,
            args: [availableUnits, nowIso, bankId, bloodGroup],
          });
        }

        const updated = await db.execute({
          sql: `SELECT inventory_id, bank_id, blood_group, available_units, last_update_timestamp
                FROM inventory WHERE bank_id = ? AND blood_group = ?`,
          args: [bankId, bloodGroup],
        });

        const row = updated.rows[0];
        return res.json({
          message: 'Inventory updated successfully',
          record: {
            inventory_id: Number(row.inventory_id),
            bank_id: Number(row.bank_id),
            blood_group: row.blood_group,
            available_units: Number(row.available_units),
            last_update_timestamp: row.last_update_timestamp,
            freshness: getFreshnessStatus(row.last_update_timestamp),
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  // View reminder history & currently stale banks
  router.get(
    '/admin/reminders',
    [
      query('bankId').optional().isInt({ min: 1 }).toInt(),
      query('limit').optional().isInt({ min: 1, max: 200 }).toInt(),
    ],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const bankId = req.query.bankId;
        const limit = req.query.limit || 50;

        const args = [];
        let where = '';
        if (bankId) {
          where = 'WHERE r.bank_id = ?';
          args.push(bankId);
        }
        args.push(limit);

        const logsRes = await db.execute({
          sql: `
            SELECT
              r.reminder_id,
              r.bank_id,
              b.name AS bank_name,
              b.city,
              r.email,
              r.stale_hours,
              r.status,
              r.message,
              r.sent_at
            FROM reminder_logs r
            INNER JOIN blood_banks b ON r.bank_id = b.bank_id
            ${where}
            ORDER BY r.reminder_id DESC
            LIMIT ?
          `,
          args,
        });

        const staleBanks = await findStaleBanks(db);

        res.json({
          staleThresholdHours: Number(process.env.STALE_HOURS_THRESHOLD || 24),
          staleBanksCount: staleBanks.length,
          staleBanks: bankId ? staleBanks.filter((b) => b.bank_id === bankId) : staleBanks,
          reminders: logsRes.rows.map((r) => ({
            reminder_id: Number(r.reminder_id),
            bank_id: Number(r.bank_id),
            bank_name: r.bank_name,
            city: r.city,
            email: r.email,
            stale_hours: Number(r.stale_hours),
            status: r.status,
            message: r.message,
            sent_at: r.sent_at,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Trigger reminder processing manually or via cron webhook
  router.post('/internal/send-reminders', async (req, res, next) => {
    try {
      const configuredSecret = process.env.INTERNAL_API_SECRET;
      if (configuredSecret) {
        const supplied = req.headers['x-internal-secret'] || req.body?.secret;
        if (supplied !== configuredSecret) {
          return res.status(401).json({ error: 'Invalid internal secret' });
        }
      }

      const db = dbProvider();
      const threshold = req.body?.staleHoursThreshold;
      const summary = await processReminders(db, { staleHoursThreshold: threshold });
      return res.json(summary);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createAdminRouter,
};
