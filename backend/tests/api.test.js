const path = require('path');
const request = require('supertest');
const { createClient } = require('@libsql/client');
const { createApp } = require('../src/app');
const { seedDatabase } = require('../src/db/seed');
const { getFreshnessStatus } = require('../src/utils/freshness');

describe('BloodConnect API (Zero-Login)', () => {
  let db;
  let app;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    db = createClient({ url: 'file::memory:' });
    await seedDatabase(db, {
      dataDir: path.resolve(__dirname, '../..'),
    });
    app = createApp(() => db);
  });

  afterAll(async () => {
    if (db && typeof db.close === 'function') {
      db.close();
    }
  });

  test('GET /api/health returns database stats and zero-login mode', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.mode).toBe('zero-login');
    expect(res.body.stats.bloodBanks).toBe(75);
    expect(res.body.stats.inventoryRecords).toBe(600);
  });

  test('GET /api/search filters by city and blood group', async () => {
    const res = await request(app).get('/api/search?city=Mysuru&group=B%2B&onlyAvailable=true');
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
    for (const item of res.body.results) {
      expect(item.city).toBe('Mysuru');
      expect(item.blood_group).toBe('B+');
      expect(item.available_units).toBeGreaterThan(0);
    }
  });

  test('GET /api/blood-banks lists blood banks by city', async () => {
    const res = await request(app).get('/api/blood-banks?city=Bengaluru');
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
    expect(res.body.bloodBanks.every((b) => b.city === 'Bengaluru')).toBe(true);
  });

  test('PUT /api/admin/inventory/:bloodGroup updates units without login', async () => {
    const res = await request(app)
      .put('/api/admin/inventory/O%2B')
      .send({ bankId: 1, available_units: 42 });

    expect(res.status).toBe(200);
    expect(res.body.record.bank_id).toBe(1);
    expect(res.body.record.blood_group).toBe('O+');
    expect(res.body.record.available_units).toBe(42);

    const check = await request(app).get('/api/admin/inventory?bankId=1');
    expect(check.status).toBe(200);
    const oPos = check.body.inventory.find((i) => i.blood_group === 'O+');
    expect(oPos.available_units).toBe(42);
  });

  test('POST /api/internal/send-reminders processes stale banks and logs history', async () => {
    const triggerRes = await request(app)
      .post('/api/internal/send-reminders')
      .send({ staleHoursThreshold: 1 });

    expect(triggerRes.status).toBe(200);
    expect(triggerRes.body.staleCount).toBeGreaterThan(0);
    expect(triggerRes.body.remindersProcessed).toBe(triggerRes.body.staleCount);

    const historyRes = await request(app).get('/api/admin/reminders?limit=10');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.reminders.length).toBeGreaterThan(0);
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
});
