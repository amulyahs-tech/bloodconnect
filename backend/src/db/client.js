const fs = require('fs');
const path = require('path');
const { createClient } = require('@libsql/client');

let clientInstance = null;

function resolveDbUrl(rawUrl) {
  const cleaned = String(rawUrl || process.env.TURSO_DATABASE_URL || '')
    .trim()
    .replace(/^["']|["']$/g, '');
  const url = cleaned || 'file:./data/bloodconnect.db';
  if (url.startsWith('http://app.turso.tech') || url.startsWith('https://app.turso.tech')) {
    throw new Error(
      'Invalid TURSO_DATABASE_URL: you pasted the Turso web dashboard URL (app.turso.tech). Copy the database URL starting with "libsql://...turso.io" instead.'
    );
  }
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

function getAuthToken() {
  const token = String(process.env.TURSO_AUTH_TOKEN || '')
    .trim()
    .replace(/^["']|["']$/g, '');
  return token || undefined;
}

function getDbClient(overrideUrl) {
  if (overrideUrl) {
    return createClient({
      url: resolveDbUrl(overrideUrl),
      authToken: getAuthToken(),
    });
  }

  if (!clientInstance) {
    clientInstance = createClient({
      url: resolveDbUrl(),
      authToken: getAuthToken(),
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
