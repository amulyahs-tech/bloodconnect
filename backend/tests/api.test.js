const path = require('path');
const request = require('supertest');
const { createClient } = require('@libsql/client');
const { createApp } = require('../src/app');
const { seedDatabase } = require('../src/db/seed');
const { getFreshnessStatus } = require('../src/utils/freshness');

describe('BloodConnect API (Zero-Login Mobile + JWT Admin Dashboard)', () => {
  let db;
  let app;
  let adminToken;
  let bank1Token;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    db = createClient({ url: 'file::memory:' });
    await seedDatabase(db, {
      dataDir: path.resolve(__dirname, '../..'),
    });
    app = createApp(() => db);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: process.env.ADMIN_DEFAULT_PASSWORD || 'bloodconnect123' });
    adminToken = adminLogin.body.token;

    const bank1Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'bank1', password: process.env.STAFF_DEFAULT_PASSWORD || 'staff123' });
    bank1Token = bank1Login.body.token;
  });

  afterAll(async () => {
    if (db && typeof db.close === 'function') {
      db.close();
    }
  });

  test('GET /api/health returns database stats without login', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.stats.bloodBanks).toBe(75);
    expect(res.body.stats.inventoryRecords).toBe(600);

    const freshSummary = await request(app).get('/api/freshness/summary');
    expect(freshSummary.status).toBe(200);
    expect(freshSummary.body.intervalMinutes).toBe(30);
    expect(freshSummary.body.cronExpression).toBe('*/30 * * * *');
    expect(freshSummary.body.greenCount + freshSummary.body.yellowCount + freshSummary.body.redCount).toBe(600);
  });

  test('GET /api/search filters by city and blood group without login', async () => {
    const res = await request(app).get('/api/search?city=Mysuru&group=B%2B&onlyAvailable=true');
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
    for (const item of res.body.results) {
      expect(item.city).toBe('Mysuru');
      expect(item.blood_group).toBe('B+');
      expect(item.available_units).toBeGreaterThan(0);
    }

    for (const tier of ['green', 'yellow', 'red']) {
      const fRes = await request(app).get(`/api/search?freshness=${tier}&onlyAvailable=true`);
      expect(fRes.status).toBe(200);
      expect(fRes.body.count).toBeGreaterThan(0);
      expect(fRes.body.results.every((r) => r.freshness.level === tier)).toBe(true);
    }
  });

  test('GET /api/blood-banks lists blood banks by city without login', async () => {
    const res = await request(app).get('/api/blood-banks?city=Bengaluru');
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
    expect(res.body.bloodBanks.every((b) => b.city === 'Bengaluru')).toBe(true);
  });

  test('Admin endpoints reject unauthenticated requests and enforce bank-level staff access', async () => {
    const unauth = await request(app).get('/api/admin/inventory?bankId=1');
    expect(unauth.status).toBe(401);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong-password' });
    expect(badLogin.status).toBe(401);

    const emailLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'krhospital.mysuru@example.com', password: process.env.STAFF_DEFAULT_PASSWORD || 'staff123' });
    expect(emailLogin.status).toBe(200);
    expect(emailLogin.body.user.bank_id).toBe(1);

    const forbidden = await request(app)
      .put('/api/admin/inventory/O%2B')
      .set('Authorization', `Bearer ${bank1Token}`)
      .send({ bankId: 2, available_units: 10 });
    expect(forbidden.status).toBe(403);
  });

  test('PUT /api/admin/inventory/:bloodGroup updates units with valid admin JWT', async () => {
    const res = await request(app)
      .put('/api/admin/inventory/O%2B')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: 1, available_units: 42 });

    expect(res.status).toBe(200);
    expect(res.body.record.bank_id).toBe(1);
    expect(res.body.record.blood_group).toBe('O+');
    expect(res.body.record.available_units).toBe(42);

    const check = await request(app)
      .get('/api/admin/inventory?bankId=1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(check.status).toBe(200);
    const oPos = check.body.inventory.find((i) => i.blood_group === 'O+');
    expect(oPos.available_units).toBe(42);
  });

  test('POST /api/admin/send-reminders sends stock alert reminders from Admin Dashboard', async () => {
    const triggerRes = await request(app)
      .post('/api/admin/send-reminders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ staleHoursThreshold: 1, lowUnitsThreshold: 4, includeLowStock: true });

    expect(triggerRes.status).toBe(200);
    expect(triggerRes.body.remindersProcessed).toBeGreaterThan(0);
    expect(triggerRes.body.lowStockCount).toBeGreaterThan(0);

    const historyRes = await request(app)
      .get('/api/admin/reminders?limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.reminders.length).toBeGreaterThan(0);
    expect(historyRes.body.lowStockAlerts.length).toBeGreaterThan(0);

    const publicAlerts = await request(app).get('/api/alerts');
    expect(publicAlerts.status).toBe(200);
    expect(publicAlerts.body.alerts.length).toBeGreaterThan(0);
    expect(publicAlerts.body.lowStockAlerts.length).toBeGreaterThan(0);
  });

  test('Freshness validation classifies green (<=2d), yellow (2-4d), and red (>4d)', () => {
    const now = Date.now();
    const within2Days = new Date(now - 24 * 3600 * 1000).toISOString();
    const twoToFourDays = new Date(now - 72 * 3600 * 1000).toISOString();
    const overFourDays = new Date(now - 120 * 3600 * 1000).toISOString();

    expect(getFreshnessStatus(within2Days, now).level).toBe('green');
    expect(getFreshnessStatus(twoToFourDays, now).level).toBe('yellow');
    expect(getFreshnessStatus(overFourDays, now).level).toBe('red');
  });

  test('POST /api/swaps atomically swaps blood units without login for mobile app', async () => {
    const b1Before = await request(app)
      .get('/api/admin/inventory?bankId=1')
      .set('Authorization', `Bearer ${adminToken}`);
    const b2Before = await request(app)
      .get('/api/admin/inventory?bankId=2')
      .set('Authorization', `Bearer ${adminToken}`);
    const b1BPosBefore = b1Before.body.inventory.find((i) => i.blood_group === 'B+').available_units;
    const b1APosBefore = b1Before.body.inventory.find((i) => i.blood_group === 'A+').available_units;
    const b2BPosBefore = b2Before.body.inventory.find((i) => i.blood_group === 'B+').available_units;
    const b2APosBefore = b2Before.body.inventory.find((i) => i.blood_group === 'A+').available_units;

    const swapRes = await request(app)
      .post('/api/swaps')
      .send({
        fromBankId: 1,
        toBankId: 2,
        giveBloodGroup: 'B+',
        giveUnits: 3,
        receiveBloodGroup: 'A+',
        receiveUnits: 2,
        notes: 'Emergency unit exchange',
      });

    expect(swapRes.status).toBe(201);
    expect(swapRes.body.swap.swap_type).toBe('swap');
    expect(swapRes.body.swap.give_units).toBe(3);
    expect(swapRes.body.swap.receive_units).toBe(2);

    const b1After = await request(app)
      .get('/api/admin/inventory?bankId=1')
      .set('Authorization', `Bearer ${adminToken}`);
    const b2After = await request(app)
      .get('/api/admin/inventory?bankId=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(b1After.body.inventory.find((i) => i.blood_group === 'B+').available_units).toBe(b1BPosBefore - 3);
    expect(b1After.body.inventory.find((i) => i.blood_group === 'A+').available_units).toBe(b1APosBefore + 2);
    expect(b2After.body.inventory.find((i) => i.blood_group === 'B+').available_units).toBe(b2BPosBefore + 3);
    expect(b2After.body.inventory.find((i) => i.blood_group === 'A+').available_units).toBe(b2APosBefore - 2);

    const badSwap = await request(app)
      .post('/api/swaps')
      .send({
        fromBankId: 1,
        toBankId: 2,
        giveBloodGroup: 'O-',
        giveUnits: 9999,
      });
    expect(badSwap.status).toBe(400);

    const listRes = await request(app).get('/api/swaps?limit=5');
    expect(listRes.status).toBe(200);
    expect(listRes.body.swaps.length).toBeGreaterThan(0);
  });

  test('POST /api/bank/auto-sync and 30-min bank feeds update stock from blood bank only', async () => {
    const beforeRes = await request(app)
      .get('/api/admin/inventory?bankId=1')
      .set('Authorization', `Bearer ${bank1Token}`);
    const beforeBPos = beforeRes.body.inventory.find((i) => i.blood_group === 'B+').available_units;

    const deniedCrossBank = await request(app)
      .post('/api/bank/auto-sync')
      .set('Authorization', `Bearer ${bank1Token}`)
      .send({
        bankId: 2,
        updates: [{ blood_group: 'B+', delta: -2 }],
      });
    expect(deniedCrossBank.status).toBe(403);

    const deltaSyncRes = await request(app)
      .post('/api/bank/auto-sync')
      .set('Authorization', `Bearer ${bank1Token}`)
      .send({
        source: 'barcode-scanner',
        updates: [{ blood_group: 'B+', delta: -2 }],
      });
    expect(deltaSyncRes.status).toBe(200);
    expect(deltaSyncRes.body.bank_id).toBe(1);
    expect(deltaSyncRes.body.updatedGroups[0].available_units).toBe(Math.max(0, beforeBPos - 2));

    const registerFeed = await request(app)
      .put('/api/admin/bank-feeds/1')
      .set('Authorization', `Bearer ${bank1Token}`)
      .send({ feedUrl: 'https://hospital.example.org/api/blood-stock', enabled: true });
    expect(registerFeed.status).toBe(200);

    const prevFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ updates: [{ blood_group: 'B+', available_units: 37 }] }),
    });
    try {
      const runFeedRes = await request(app)
        .post('/api/admin/bank-sync/run')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(runFeedRes.status).toBe(200);
      expect(runFeedRes.body.feedsProcessed).toBe(1);
      expect(runFeedRes.body.results[0].status).toBe('synced');

      const afterRes = await request(app)
        .get('/api/admin/inventory?bankId=1')
        .set('Authorization', `Bearer ${bank1Token}`);
      expect(afterRes.body.inventory.find((i) => i.blood_group === 'B+').available_units).toBe(37);
    } finally {
      global.fetch = prevFetch;
    }
  });
});
