require('dotenv').config();
const { createApp } = require('./app');
const { getDbClient } = require('./db/client');
const { seedDatabase } = require('./db/seed');
const { startReminderScheduler } = require('./services/reminderService');

const PORT = Number(process.env.PORT || 4000);

async function bootstrap() {
  const db = getDbClient();
  const seedResult = await seedDatabase(db);
  console.log('Database ready:', seedResult);

  startReminderScheduler(db);

  const app = createApp(() => db);
  app.listen(PORT, () => {
    console.log(`BloodConnect API listening on port ${PORT} (Zero-Login Mode)`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start BloodConnect server:', err);
  process.exit(1);
});
