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

  // List blood swaps between blood banks (Zero-login)
  router.get(
    '/swaps',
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
          where = 'WHERE s.from_bank_id = ? OR s.to_bank_id = ?';
          args.push(bankId, bankId);
        }
        args.push(limit);

        const swapsRes = await db.execute({
          sql: `
            SELECT
              s.swap_id,
              s.from_bank_id,
              fb.name AS from_bank_name,
              fb.city AS from_city,
              s.to_bank_id,
              tb.name AS to_bank_name,
              tb.city AS to_city,
              s.give_blood_group,
              s.give_units,
              s.receive_blood_group,
              s.receive_units,
              s.swap_type,
              s.notes,
              s.status,
              s.created_at
            FROM blood_swaps s
            INNER JOIN blood_banks fb ON s.from_bank_id = fb.bank_id
            INNER JOIN blood_banks tb ON s.to_bank_id = tb.bank_id
            ${where}
            ORDER BY s.swap_id DESC
            LIMIT ?
          `,
          args,
        });

        res.json({
          count: swapsRes.rows.length,
          swaps: swapsRes.rows.map((r) => ({
            swap_id: Number(r.swap_id),
            from_bank_id: Number(r.from_bank_id),
            from_bank_name: r.from_bank_name,
            from_city: r.from_city,
            to_bank_id: Number(r.to_bank_id),
            to_bank_name: r.to_bank_name,
            to_city: r.to_city,
            give_blood_group: r.give_blood_group,
            give_units: Number(r.give_units),
            receive_blood_group: r.receive_blood_group || null,
            receive_units: Number(r.receive_units || 0),
            swap_type: r.swap_type,
            notes: r.notes || '',
            status: r.status,
            created_at: r.created_at,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Execute an atomic blood swap or transfer between two blood banks (Zero-login)
  router.post(
    '/swaps',
    [
      body('fromBankId').isInt({ min: 1 }).toInt(),
      body('toBankId').isInt({ min: 1 }).toInt(),
      body('giveBloodGroup').isString().custom((val) => BLOOD_GROUPS.includes(val)),
      body('giveUnits').isInt({ min: 1, max: 5000 }).toInt(),
      body('receiveBloodGroup')
        .optional({ values: 'falsy' })
        .isString()
        .custom((val) => BLOOD_GROUPS.includes(val)),
      body('receiveUnits').optional().isInt({ min: 0, max: 5000 }).toInt(),
      body('notes').optional().isString().trim().isLength({ max: 240 }),
    ],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const {
          fromBankId,
          toBankId,
          giveBloodGroup,
          giveUnits,
          receiveBloodGroup,
          receiveUnits = 0,
          notes = '',
        } = req.body;

        if (fromBankId === toBankId) {
          return res.status(400).json({ error: 'Source and target blood banks must be different.' });
        }
        if (receiveUnits > 0 && !receiveBloodGroup) {
          return res.status(400).json({ error: 'Select a blood group to receive for mutual swaps.' });
        }

        const banksRes = await db.execute({
          sql: 'SELECT bank_id, name, city FROM blood_banks WHERE bank_id IN (?, ?)',
          args: [fromBankId, toBankId],
        });
        if (banksRes.rows.length < 2) {
          return res.status(404).json({ error: 'One or both blood banks were not found.' });
        }

        const fromGiveRes = await db.execute({
          sql: 'SELECT available_units FROM inventory WHERE bank_id = ? AND blood_group = ?',
          args: [fromBankId, giveBloodGroup],
        });
        const fromAvailable = Number(fromGiveRes.rows[0]?.available_units || 0);
        if (fromAvailable < giveUnits) {
          return res.status(400).json({
            error: `Insufficient ${giveBloodGroup} stock at source bank (${fromAvailable} available, ${giveUnits} requested).`,
          });
        }

        if (receiveUnits > 0) {
          const toReceiveRes = await db.execute({
            sql: 'SELECT available_units FROM inventory WHERE bank_id = ? AND blood_group = ?',
            args: [toBankId, receiveBloodGroup],
          });
          const toAvailable = Number(toReceiveRes.rows[0]?.available_units || 0);
          if (toAvailable < receiveUnits) {
            return res.status(400).json({
              error: `Insufficient ${receiveBloodGroup} stock at partner bank (${toAvailable} available, ${receiveUnits} requested).`,
            });
          }
        }

        const nowIso = new Date().toISOString();
        const swapType = receiveUnits > 0 ? 'swap' : 'transfer';
        const batch = [
          {
            sql: `UPDATE inventory
                  SET available_units = available_units - ?, last_update_timestamp = ?
                  WHERE bank_id = ? AND blood_group = ?`,
            args: [giveUnits, nowIso, fromBankId, giveBloodGroup],
          },
          {
            sql: `INSERT INTO inventory (bank_id, blood_group, available_units, last_update_timestamp)
                  VALUES (?, ?, ?, ?)
                  ON CONFLICT(bank_id, blood_group) DO UPDATE SET
                    available_units = available_units + excluded.available_units,
                    last_update_timestamp = excluded.last_update_timestamp`,
            args: [toBankId, giveBloodGroup, giveUnits, nowIso],
          },
        ];

        if (receiveUnits > 0) {
          batch.push(
            {
              sql: `UPDATE inventory
                    SET available_units = available_units - ?, last_update_timestamp = ?
                    WHERE bank_id = ? AND blood_group = ?`,
              args: [receiveUnits, nowIso, toBankId, receiveBloodGroup],
            },
            {
              sql: `INSERT INTO inventory (bank_id, blood_group, available_units, last_update_timestamp)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(bank_id, blood_group) DO UPDATE SET
                      available_units = available_units + excluded.available_units,
                      last_update_timestamp = excluded.last_update_timestamp`,
              args: [fromBankId, receiveBloodGroup, receiveUnits, nowIso],
            }
          );
        }

        batch.push({
          sql: `INSERT INTO blood_swaps
                (from_bank_id, to_bank_id, give_blood_group, give_units, receive_blood_group, receive_units, swap_type, notes, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`,
          args: [
            fromBankId,
            toBankId,
            giveBloodGroup,
            giveUnits,
            receiveUnits > 0 ? receiveBloodGroup : null,
            receiveUnits,
            swapType,
            notes,
            nowIso,
          ],
        });

        await db.batch(batch, 'write');

        const latestRes = await db.execute({
          sql: `
            SELECT
              s.*,
              fb.name AS from_bank_name,
              fb.city AS from_city,
              tb.name AS to_bank_name,
              tb.city AS to_city
            FROM blood_swaps s
            INNER JOIN blood_banks fb ON s.from_bank_id = fb.bank_id
            INNER JOIN blood_banks tb ON s.to_bank_id = tb.bank_id
            ORDER BY s.swap_id DESC
            LIMIT 1
          `,
        });

        const row = latestRes.rows[0];
        return res.status(201).json({
          message: swapType === 'swap' ? 'Blood swap completed successfully' : 'Blood transfer completed successfully',
          swap: {
            swap_id: Number(row.swap_id),
            from_bank_id: Number(row.from_bank_id),
            from_bank_name: row.from_bank_name,
            from_city: row.from_city,
            to_bank_id: Number(row.to_bank_id),
            to_bank_name: row.to_bank_name,
            to_city: row.to_city,
            give_blood_group: row.give_blood_group,
            give_units: Number(row.give_units),
            receive_blood_group: row.receive_blood_group || null,
            receive_units: Number(row.receive_units || 0),
            swap_type: row.swap_type,
            notes: row.notes || '',
            status: row.status,
            created_at: row.created_at,
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}

module.exports = {
  createAdminRouter,
};
