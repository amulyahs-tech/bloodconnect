const express = require('express');
const rateLimit = require('express-rate-limit');
const { query, param, validationResult } = require('express-validator');
const { getDbClient } = require('../db/client');
const { BLOOD_GROUPS } = require('../db/schema');
const { getFreshnessStatus } = require('../utils/freshness');
const { findLowStockAlerts, findStaleBanks, runFreshnessAudit } = require('../services/reminderService');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: 'Invalid request parameters', details: errors.array() });
  }
  return next();
}

function createPublicRouter(dbProvider = getDbClient) {
  const router = express.Router();

  const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many search requests, please try again shortly.' },
  });

  router.get('/health', async (req, res, next) => {
    try {
      const db = dbProvider();
      const banksRes = await db.execute('SELECT COUNT(*) AS count FROM blood_banks');
      const stockRes = await db.execute('SELECT COUNT(*) AS count, COALESCE(SUM(available_units), 0) AS units FROM inventory');
      const dbUrl = process.env.TURSO_DATABASE_URL || 'file:./data/bloodconnect.db';
      res.json({
        status: 'ok',
        service: 'BloodConnect API',
        mode: 'zero-login',
        database: dbUrl.startsWith('libsql://') || dbUrl.startsWith('https://') ? 'turso-cloud' : 'libsql-local',
        timestamp: new Date().toISOString(),
        stats: {
          bloodBanks: Number(banksRes.rows[0]?.count || 0),
          inventoryRecords: Number(stockRes.rows[0]?.count || 0),
          totalUnitsRecorded: Number(stockRes.rows[0]?.units || 0),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/freshness/summary', async (req, res, next) => {
    try {
      const summary = await runFreshnessAudit(dbProvider());
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  router.get('/cities', async (req, res, next) => {
    try {
      const db = dbProvider();
      const result = await db.execute(`
        SELECT city, state, COUNT(*) AS bank_count
        FROM blood_banks
        GROUP BY city, state
        ORDER BY city ASC
      `);
      res.json({
        cities: result.rows.map((r) => ({
          city: r.city,
          state: r.state,
          bankCount: Number(r.bank_count),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/search',
    searchLimiter,
    [
      query('city').optional().isString().trim().isLength({ max: 100 }),
      query('group')
        .optional({ values: 'falsy' })
        .isString()
        .trim()
        .custom((val) => val === 'ALL' || BLOOD_GROUPS.includes(val)),
      query('onlyAvailable').optional().isBoolean().toBoolean(),
      query('freshness').optional().isIn(['all', 'green', 'yellow', 'red']),
    ],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const city = (req.query.city || '').trim();
        const group = (req.query.group || '').trim();
        const onlyAvailable = req.query.onlyAvailable === true;
        const freshnessFilter = (req.query.freshness || 'all').toLowerCase();

        const conditions = [];
        const args = [];

        if (city && city.toLowerCase() !== 'all') {
          conditions.push('(LOWER(b.city) LIKE LOWER(?) OR LOWER(b.state) LIKE LOWER(?) OR LOWER(b.name) LIKE LOWER(?))');
          const pattern = `%${city}%`;
          args.push(pattern, pattern, pattern);
        }

        if (group && group !== 'ALL') {
          conditions.push('i.blood_group = ?');
          args.push(group);
        }

        if (onlyAvailable) {
          conditions.push('i.available_units > 0');
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const sql = `
          SELECT
            i.inventory_id,
            i.bank_id,
            b.name AS bank_name,
            b.city,
            b.state,
            b.address,
            b.phone,
            b.email,
            i.blood_group,
            i.available_units,
            i.last_update_timestamp
          FROM inventory i
          INNER JOIN blood_banks b ON i.bank_id = b.bank_id
          ${whereClause}
          ORDER BY i.available_units DESC, i.last_update_timestamp DESC, b.name ASC
        `;

        const result = await db.execute({ sql, args });
        const mapped = result.rows
          .map((r) => ({
            inventory_id: Number(r.inventory_id),
            bank_id: Number(r.bank_id),
            bank_name: r.bank_name,
            city: r.city,
            state: r.state,
            address: r.address,
            phone: r.phone,
            email: r.email,
            blood_group: r.blood_group,
            available_units: Number(r.available_units),
            last_update_timestamp: r.last_update_timestamp,
            freshness: getFreshnessStatus(r.last_update_timestamp),
          }))
          .filter((item) => freshnessFilter === 'all' || item.freshness.level === freshnessFilter);

        res.json({
          count: mapped.length,
          disclaimer:
            'Recorded inventory only. Contact the blood bank directly to confirm physical availability before making arrangements.',
          results: mapped,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/blood-banks',
    [
      query('city').optional().isString().trim().isLength({ max: 100 }),
      query('q').optional().isString().trim().isLength({ max: 120 }),
    ],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const city = (req.query.city || '').trim();
        const q = (req.query.q || '').trim();

        const conditions = [];
        const args = [];

        if (city && city.toLowerCase() !== 'all') {
          conditions.push('LOWER(b.city) LIKE LOWER(?)');
          args.push(`%${city}%`);
        }
        if (q) {
          conditions.push('(LOWER(b.name) LIKE LOWER(?) OR LOWER(b.address) LIKE LOWER(?) OR LOWER(b.city) LIKE LOWER(?))');
          const pat = `%${q}%`;
          args.push(pat, pat, pat);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const banksRes = await db.execute({
          sql: `
            SELECT
              b.bank_id,
              b.name,
              b.city,
              b.state,
              b.country,
              b.address,
              b.phone,
              b.email,
              COALESCE(SUM(i.available_units), 0) AS total_units,
              MAX(i.last_update_timestamp) AS latest_update
            FROM blood_banks b
            LEFT JOIN inventory i ON b.bank_id = i.bank_id
            ${whereClause}
            GROUP BY b.bank_id
            ORDER BY b.city ASC, b.name ASC
          `,
          args,
        });

        res.json({
          count: banksRes.rows.length,
          bloodBanks: banksRes.rows.map((b) => ({
            bank_id: Number(b.bank_id),
            name: b.name,
            city: b.city,
            state: b.state,
            country: b.country,
            address: b.address,
            phone: b.phone,
            email: b.email,
            total_units: Number(b.total_units),
            latest_update: b.latest_update,
            freshness: getFreshnessStatus(b.latest_update),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/blood-banks/:bankId',
    [param('bankId').isInt({ min: 1 }).toInt()],
    handleValidation,
    async (req, res, next) => {
      try {
        const db = dbProvider();
        const bankId = req.params.bankId;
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
          bank: {
            bank_id: Number(b.bank_id),
            name: b.name,
            city: b.city,
            state: b.state,
            country: b.country,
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

  // Read-only public alerts feed for the zero-login mobile app
  router.get('/alerts', async (req, res, next) => {
    try {
      const db = dbProvider();
      const staleThresholdHours = Number(process.env.STALE_HOURS_THRESHOLD || 48);
      const lowUnitsThreshold = Number(process.env.LOW_UNITS_THRESHOLD || 4);

      const [staleBanks, lowStockAlerts, logsRes] = await Promise.all([
        findStaleBanks(db, staleThresholdHours),
        findLowStockAlerts(db, lowUnitsThreshold),
        db.execute({
          sql: `
            SELECT
              r.reminder_id,
              r.bank_id,
              b.name AS bank_name,
              b.city,
              r.stale_hours,
              r.status,
              r.message,
              r.sent_at
            FROM reminder_logs r
            INNER JOIN blood_banks b ON r.bank_id = b.bank_id
            ORDER BY r.reminder_id DESC
            LIMIT 25
          `,
          args: [],
        }),
      ]);

      return res.json({
        staleThresholdHours,
        lowUnitsThreshold,
        staleBanksCount: staleBanks.length,
        lowStockAlertsCount: lowStockAlerts.length,
        staleBanks,
        lowStockAlerts,
        alerts: logsRes.rows.map((r) => ({
          reminder_id: Number(r.reminder_id),
          bank_id: Number(r.bank_id),
          bank_name: r.bank_name,
          city: r.city,
          stale_hours: Number(r.stale_hours),
          status: r.status,
          message: r.message,
          sent_at: r.sent_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createPublicRouter,
};
