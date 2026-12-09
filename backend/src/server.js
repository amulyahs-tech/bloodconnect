require('dotenv').config();
const { createApp } = require('./app');
const { getDbClient, setDbClient } = require('./db/client');
const { seedDatabase } = require('./db/seed');
const { startReminderScheduler } = require('./services/reminderService');
const { startBankSyncScheduler } = require('./services/bankSyncService');

const PORT = Number(process.env.PORT || 4000);

async function bootstrap() {
  let db;
  let activeMode = 'turso-or-env';
  try {
    db = getDbClient();
    const seedResult = await seedDatabase(db);
    console.log('Database ready:', seedResult);
  } catch (err) {
    console.error('Configured database failed, falling back to local SQLite:', err.message);
    process.env.TURSO_DATABASE_URL = 'file:./data/bloodconnect.db';
    db = getDbClient('file:./data/bloodconnect.db');
    setDbClient(db);
    activeMode = 'libsql-local-fallback';
    const seedResult = await seedDatabase(db);
    console.log('Fallback database ready:', activeMode, seedResult);
  }

  startReminderScheduler(db);
  startBankSyncScheduler(db);

  const app = createApp(() => db);
  app.listen(PORT, () => {
    console.log(`BloodConnect API listening on port ${PORT} (Zero-Login Mode)`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start BloodConnect server:', err);
  process.exit(1);
});
