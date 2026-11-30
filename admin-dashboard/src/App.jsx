import React, { useCallback, useEffect, useState } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

function getFreshnessInfo(isoTimestamp) {
  if (!isoTimestamp) {
    return { level: 'red', dot: '🟢'.replace('🟢', '🔴'), label: 'More than 4 days old' };
  }
  const ageHours = Math.max(0, (Date.now() - new Date(isoTimestamp).getTime()) / 3600000);
  if (ageHours <= 48) {
    return { level: 'green', dot: '🟢', label: 'Updated within 2 days' };
  }
  if (ageHours <= 96) {
    return { level: 'yellow', dot: '🟡', label: '2–4 days old' };
  }
  return { level: 'red', dot: '🔴', label: 'More than 4 days old' };
}

export default function App() {
  const [tab, setTab] = useState('inventory');
  const [health, setHealth] = useState(null);
  const [banks, setBanks] = useState([]);
  const [selectedBankId, setSelectedBankId] = useState(1);
  const [bankDetail, setBankDetail] = useState(null);
  const [draftUnits, setDraftUnits] = useState({});
  const [savingGroup, setSavingGroup] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [reminders, setReminders] = useState({ staleBanks: [], reminders: [] });
  const [searchCity, setSearchCity] = useState('');
  const [searchGroup, setSearchGroup] = useState('ALL');
  const [searchResults, setSearchResults] = useState([]);
  const [triggeringReminders, setTriggeringReminders] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const [hRes, bRes, rRes] = await Promise.all([
        fetch(`${API_BASE}/health`),
        fetch(`${API_BASE}/blood-banks`),
        fetch(`${API_BASE}/admin/reminders?limit=40`),
      ]);
      if (hRes.ok) setHealth(await hRes.json());
      if (bRes.ok) {
        const bJson = await bRes.json();
        setBanks(bJson.bloodBanks || []);
      }
      if (rRes.ok) setReminders(await rRes.json());
      setErrorMessage('');
    } catch (err) {
      setErrorMessage(`Could not reach backend API at ${API_BASE}: ${err.message}`);
    }
  }, []);

  const loadBankInventory = useCallback(async (bankId) => {
    try {
      const res = await fetch(`${API_BASE}/admin/inventory?bankId=${bankId}`);
      if (!res.ok) throw new Error('Failed to load bank inventory');
      const data = await res.json();
      setBankDetail(data);
      const nextDraft = {};
      for (const item of data.inventory || []) {
        nextDraft[item.blood_group] = String(item.available_units);
      }
      setDraftUnits(nextDraft);
    } catch (err) {
      setErrorMessage(err.message);
    }
  }, []);

  const runSearch = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchCity.trim()) params.set('city', searchCity.trim());
    if (searchGroup !== 'ALL') params.set('group', searchGroup);
    const res = await fetch(`${API_BASE}/search?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setSearchResults(data.results || []);
    }
  }, [searchCity, searchGroup]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadBankInventory(selectedBankId);
  }, [selectedBankId, loadBankInventory]);

  useEffect(() => {
    if (tab === 'search') {
      runSearch();
    }
  }, [tab, runSearch]);

  const handleSaveUnits = async (bloodGroup) => {
    const units = parseInt(draftUnits[bloodGroup] || '0', 10);
    if (Number.isNaN(units) || units < 0) return;
    setSavingGroup(bloodGroup);
    setStatusMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/inventory/${encodeURIComponent(bloodGroup)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bankId: Number(selectedBankId), available_units: units }),
      });
      if (!res.ok) throw new Error('Failed to update inventory');
      setStatusMessage(`Updated ${bloodGroup} to ${units} units for ${bankDetail?.bank?.name}.`);
      await Promise.all([loadBankInventory(selectedBankId), loadOverview()]);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setSavingGroup(null);
    }
  };

  const handleTriggerReminders = async () => {
    setTriggeringReminders(true);
    setStatusMessage('');
    try {
      const res = await fetch(`${API_BASE}/internal/send-reminders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      setStatusMessage(`Processed ${data.remindersProcessed} stale inventory reminder(s).`);
      await loadOverview();
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setTriggeringReminders(false);
    }
  };

  return (
    <div className="layout">
      <header className="topbar">
        <div className="brand">
          <h1>BloodConnect Admin Dashboard</h1>
          <p>Zero-Login Inventory Management, City Search & Reminder Monitor</p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <a
            href="/app"
            className="btn"
            style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
          >
            Open Mobile App Link (/app)
          </a>
          <span className="badge">Zero-Login Mode Active</span>
        </div>
      </header>

      {errorMessage && <div className="alert alert-warning">{errorMessage}</div>}
      {statusMessage && <div className="alert alert-success">{statusMessage}</div>}

      <section className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{health?.stats?.bloodBanks ?? banks.length}</div>
          <div className="stat-label">Registered Blood Banks</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{health?.stats?.totalUnitsRecorded ?? '—'}</div>
          <div className="stat-label">Total Recorded Blood Units</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{reminders?.staleBanks?.length ?? 0}</div>
          <div className="stat-label">Stale Banks (24h+ old)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{reminders?.reminders?.length ?? 0}</div>
          <div className="stat-label">Recent Reminder Logs</div>
        </div>
      </section>

      <section className="legend-bar">
        <span style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>Freshness Validation:</span>
        <span className="fresh-pill fresh-green">🟢 Green: Updated within 2 days</span>
        <span className="fresh-pill fresh-yellow">🟡 Yellow: 2–4 days old</span>
        <span className="fresh-pill fresh-red">🔴 Red: More than 4 days old</span>
      </section>

      <nav className="tabs">
        <button className={`tab-btn ${tab === 'inventory' ? 'active' : ''}`} onClick={() => setTab('inventory')}>
          Manage Bank Stock
        </button>
        <button className={`tab-btn ${tab === 'search' ? 'active' : ''}`} onClick={() => setTab('search')}>
          Public Search Preview
        </button>
        <button className={`tab-btn ${tab === 'reminders' ? 'active' : ''}`} onClick={() => setTab('reminders')}>
          Reminders & Stale Banks
        </button>
      </nav>

      {tab === 'inventory' && (
        <section className="card">
          <div className="controls-row">
            <select value={selectedBankId} onChange={(e) => setSelectedBankId(Number(e.target.value))}>
              {banks.map((b) => (
                <option key={b.bank_id} value={b.bank_id}>
                  {b.name} — {b.city} ({b.total_units} units)
                </option>
              ))}
            </select>
          </div>

          {bankDetail?.bank && (
            <p style={{ color: '#475569', fontSize: 13, marginTop: 0 }}>
              <strong>{bankDetail.bank.name}</strong> • {bankDetail.bank.address}, {bankDetail.bank.city},{' '}
              {bankDetail.bank.state} • {bankDetail.bank.phone} • {bankDetail.bank.email}
            </p>
          )}

          <div className="stock-grid">
            {(bankDetail?.inventory || []).map((item) => {
              const fresh = getFreshnessInfo(item.last_update_timestamp);
              return (
                <div key={item.blood_group} className="stock-item">
                  <div className="stock-top">
                    <span className="group-pill">{item.blood_group}</span>
                    <span className={`fresh-pill fresh-${fresh.level}`}>
                      {fresh.dot} {fresh.label}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                    Current: {item.available_units} units
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    Updated: {new Date(item.last_update_timestamp).toLocaleString()}
                  </div>
                  <div className="stock-edit">
                    <input
                      type="number"
                      min="0"
                      value={draftUnits[item.blood_group] ?? '0'}
                      onChange={(e) =>
                        setDraftUnits((prev) => ({ ...prev, [item.blood_group]: e.target.value }))
                      }
                    />
                    <button
                      className="btn"
                      disabled={savingGroup === item.blood_group}
                      onClick={() => handleSaveUnits(item.blood_group)}
                    >
                      {savingGroup === item.blood_group ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'search' && (
        <section className="card">
          <div className="controls-row">
            <input
              type="text"
              placeholder="Filter by city (e.g. Mysuru, Bengaluru)..."
              value={searchCity}
              onChange={(e) => setSearchCity(e.target.value)}
            />
            <select
              style={{ minWidth: 160, flex: 0 }}
              value={searchGroup}
              onChange={(e) => setSearchGroup(e.target.value)}
            >
              {['ALL', 'O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'].map((g) => (
                <option key={g} value={g}>
                  {g === 'ALL' ? 'All Groups' : g}
                </option>
              ))}
            </select>
            <button className="btn" onClick={runSearch}>
              Search
            </button>
          </div>
          <div className="alert alert-warning">
            Displays recorded inventory only. Confirm physical availability directly with the blood bank.
          </div>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Blood Bank</th>
                <th>City</th>
                <th>Group</th>
                <th>Units</th>
                <th>Freshness</th>
                <th>Phone</th>
                <th>Last Updated</th>
              </tr>
            </thead>
            <tbody>
              {searchResults.slice(0, 60).map((r) => {
                const fresh = getFreshnessInfo(r.last_update_timestamp);
                return (
                  <tr key={`${r.bank_id}-${r.blood_group}`}>
                    <td>{r.bank_name}</td>
                    <td>{r.city}</td>
                    <td>
                      <span className="group-pill">{r.blood_group}</span>
                    </td>
                    <td>
                      <strong>{r.available_units}</strong>
                    </td>
                    <td>
                      <span className={`fresh-pill fresh-${fresh.level}`}>
                        {fresh.dot} {fresh.label}
                      </span>
                    </td>
                    <td>{r.phone}</td>
                    <td>{new Date(r.last_update_timestamp).toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {tab === 'reminders' && (
        <section className="card">
          <div className="controls-row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>Stale Inventory Reminders</h2>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                Scheduled via node-cron and dispatched via Nodemailer SMTP (or simulated if SMTP is unconfigured).
              </p>
            </div>
            <button className="btn btn-secondary" disabled={triggeringReminders} onClick={handleTriggerReminders}>
              {triggeringReminders ? 'Processing...' : 'Run Reminder Check Now'}
            </button>
          </div>

          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bank</th>
                <th>City</th>
                <th>Email</th>
                <th>Status</th>
                <th>Message</th>
                <th>Sent At</th>
              </tr>
            </thead>
            <tbody>
              {(reminders.reminders || []).map((log) => (
                <tr key={log.reminder_id}>
                  <td>{log.bank_name}</td>
                  <td>{log.city}</td>
                  <td>{log.email}</td>
                  <td>{log.status}</td>
                  <td>{log.message}</td>
                  <td>{new Date(log.sent_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}
    </div>
  );
}
