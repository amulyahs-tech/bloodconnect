const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const { getDbClient } = require('./db/client');
const { createPublicRouter } = require('./routes/publicRoutes');
const { createAuthRouter } = require('./routes/authRoutes');
const { createAdminRouter } = require('./routes/adminRoutes');

function createApp(dbProvider = getDbClient) {
  const app = express();

  const corsOrigins = process.env.CORS_ORIGINS || '*';
  app.use(compression());
  app.use(
    cors({
      origin: corsOrigins === '*' ? '*' : corsOrigins.split(',').map((o) => o.trim()),
    })
  );
  app.use(express.json());

  app.get('/api', (req, res) => {
    res.json({
      name: 'BloodConnect API',
      status: 'running',
      mode: 'zero-login',
      endpoints: [
        'GET /api/health',
        'GET /api/cities',
        'GET /api/search?city={city}&group={bloodGroup}',
        'GET /api/blood-banks?city={city}',
        'GET /api/blood-banks/:bankId',
        'GET /api/admin/inventory?bankId={bankId}',
        'PUT /api/admin/inventory/:bloodGroup',
        'GET /api/admin/reminders',
        'POST /api/internal/send-reminders',
      ],
    });
  });

  app.use('/api', createPublicRouter(dbProvider));
  app.use('/api', createAuthRouter(dbProvider));
  app.use('/api', createAdminRouter(dbProvider));

  const mobileWebDist = path.resolve(__dirname, '../../mobile/dist');
  if (fs.existsSync(mobileWebDist)) {
    app.use(
      '/app/_expo/static',
      express.static(path.join(mobileWebDist, '_expo/static'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use('/app', express.static(mobileWebDist, { index: false, maxAge: '1h' }));
    app.get(/^\/app(\/.*)?$/, (req, res) => {
      const indexPath = path.join(mobileWebDist, 'index.html');
      let html = fs.readFileSync(indexPath, 'utf8');
      if (!html.includes('rel="manifest"')) {
        html = html.replace(
          '</head>',
          '<link rel="manifest" href="/app/manifest.json" />\n<link rel="apple-touch-icon" href="/app/apple-touch-icon.png" />\n</head>'
        );
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(html);
    });
  }

  const dashboardDist = path.resolve(__dirname, '../../admin-dashboard/dist');
  if (fs.existsSync(dashboardDist)) {
    app.use(
      '/assets',
      express.static(path.join(dashboardDist, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(dashboardDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api|\/app).*/, (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dashboardDist, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res.redirect('/api');
    });
  }

  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('API Error:', err);
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}

module.exports = {
  createApp,
};
