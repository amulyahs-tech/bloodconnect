const jwt = require('jsonwebtoken');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'bloodconnect-dev-jwt-secret-change-in-prod';
}

function signAdminToken(adminUser) {
  return jwt.sign(
    {
      admin_id: Number(adminUser.admin_id),
      username: adminUser.username,
      role: adminUser.role,
      bank_id: Number(adminUser.bank_id),
    },
    getJwtSecret(),
    { expiresIn: '24h' }
  );
}

function requireAdminAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token) {
    return res.status(401).json({ error: 'Admin authentication required' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.adminUser = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}

module.exports = {
  getJwtSecret,
  signAdminToken,
  requireAdminAuth,
};
