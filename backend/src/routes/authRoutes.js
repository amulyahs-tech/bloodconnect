const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const { getDbClient } = require('../db/client');
const { requireAdminAuth, signAdminToken } = require('../middleware/auth');

function createAuthRouter(dbProvider = getDbClient) {
  const router = express.Router();

  router.post(
    '/auth/login',
    [
      body('username').isString().trim().notEmpty(),
      body('password').isString().notEmpty(),
    ],
    async (req, res, next) => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ error: 'Username and password are required' });
      }

      try {
        const db = dbProvider();
        const { username, password } = req.body;

        const result = await db.execute({
          sql: `
            SELECT a.admin_id, a.bank_id, a.username, a.password_hash, a.role,
                   b.name AS bank_name, b.city AS bank_city
            FROM admin_credentials a
            LEFT JOIN blood_banks b ON a.bank_id = b.bank_id
            WHERE LOWER(a.username) = LOWER(?)
               OR (a.role = 'staff' AND LOWER(b.email) = LOWER(?))
            LIMIT 1
          `,
          args: [username.trim(), username.trim()],
        });

        if (result.rows.length === 0) {
          return res.status(401).json({ error: 'Invalid username or password' });
        }

        const user = result.rows[0];
        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) {
          return res.status(401).json({ error: 'Invalid username or password' });
        }

        const token = signAdminToken(user);
        return res.json({
          token,
          user: {
            admin_id: Number(user.admin_id),
            username: user.username,
            role: user.role,
            bank_id: Number(user.bank_id),
            bank_name: user.bank_name,
            bank_city: user.bank_city,
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/auth/me', requireAdminAuth, async (req, res, next) => {
    try {
      const db = dbProvider();
      const result = await db.execute({
        sql: `
          SELECT a.admin_id, a.bank_id, a.username, a.role,
                 b.name AS bank_name, b.city AS bank_city
          FROM admin_credentials a
          LEFT JOIN blood_banks b ON a.bank_id = b.bank_id
          WHERE a.admin_id = ?
          LIMIT 1
        `,
        args: [req.adminUser.admin_id],
      });

      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Account no longer exists' });
      }

      const user = result.rows[0];
      return res.json({
        user: {
          admin_id: Number(user.admin_id),
          username: user.username,
          role: user.role,
          bank_id: Number(user.bank_id),
          bank_name: user.bank_name,
          bank_city: user.bank_city,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createAuthRouter,
};
