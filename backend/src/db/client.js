const fs = require('fs');
const path = require('path');
const { createClient } = require('@libsql/client');

let clientInstance = null;

function resolveDbUrl(rawUrl) {
  const url = rawUrl || process.env.TURSO_DATABASE_URL || 'file:./data/bloodconnect.db';
  if (url.startsWith('file:') && url !== 'file::memory:' && !url.startsWith('file::memory:')) {
    const filePart = url.slice('file:'.length);
    const resolved = path.isAbsolute(filePart)
      ? filePart
      : path.resolve(__dirname, '../..', filePart);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    return `file:${resolved.replace(/\\/g, '/')}`;
  }
  return url;
}

function getDbClient(overrideUrl) {
  if (overrideUrl) {
    return createClient({
      url: resolveDbUrl(overrideUrl),
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
  }

  if (!clientInstance) {
    clientInstance = createClient({
      url: resolveDbUrl(),
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
  }
  return clientInstance;
}

function setDbClient(client) {
  clientInstance = client;
}

module.exports = {
  getDbClient,
  setDbClient,
};
