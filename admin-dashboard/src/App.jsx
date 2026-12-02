import React, { useCallback, useEffect, useState } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';
const TOKEN_KEY = 'bloodconnect_admin_jwt';

function getFreshnessInfo(isoTimestamp) {
  if (!isoTimestamp) {
    return { level: 'red', dot: '🔴', label: 'More than 4 days old' };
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
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [adminUser, setAdminUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(Boolean(localStorage.getItem(TOKEN_KEY)));
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState('inventory');
  const [health, setHealth] = useState(null);
  const [banks, setBanks] = useState([]);
  const [selectedBankId, setSelectedBankId] = useState(1);
  const [bankDetail, setBankDetail] = useState(null);
  const [draftUnits, setDraftUnits] = useState({});
  const [savingGroup, setSavingGroup] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [reminders, setReminders] = useState({ staleBanks: [], lowStockAlerts: [], reminders: [] });
  const [searchCity, setSearchCity] = useState('');
  const [searchGroup, setSearchGroup] = useState('ALL');
  const [searchResults, setSearchResults] = useState([]);
  const [triggeringReminders, setTriggeringReminders] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customBankId, setCustomBankId] = useState(1);
  const [bankEmailInput, setBankEmailInput] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [swaps, setSwaps] = useState([]);
  const [swapFromBankId, setSwapFromBankId] = useState(1);
  const [swapToBankId, setSwapToBankId] = useState(2);
  const [swapGiveGroup, setSwapGiveGroup] = useState('B+');
  const [swapGiveUnits, setSwapGiveUnits] = useState(2);
  const [swapReceiveGroup, setSwapReceiveGroup] = useState('A+');
  const [swapReceiveUnits, setSwapReceiveUnits] = useState(2);
  const [swapNote, setSwapNote] = useState('');
  const [submittingSwap, setSubmittingSwap] = useState(false);

  const authHeaders = useCallback(
    (extra = {}) => ({
      ...extra,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const handleLogout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken('');
    setAdminUser(null);
    setBankDetail(null);
    setStatusMessage('');
    setErrorMessage('');
  }, []);

  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      return;
    }
    setAuthChecking(true);
    fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error('Session expired');
        const data = await res.json();
        setAdminUser(data.user);
        setSelectedBankId(data.user.bank_id || 1);
        setCustomBankId(data.user.bank_id || 1);
      })
      .catch(() => {
        handleLogout();
      })
      .finally(() => setAuthChecking(false));
  }, [token, handleLogout]);

  const loadOverview = useCallback(async () => {
    if (!token || !adminUser) return;
    try {
      const [hRes, bRes, rRes, sRes] = await Promise.all([
        fetch(`${API_BASE}/health`),
        fetch(`${API_BASE}/blood-banks`),
        fetch(`${API_BASE}/admin/reminders?limit=40`, { headers: authHeaders() }),
        fetch(`${API_BASE}/swaps?limit=30`),
      ]);
      if (rRes.status === 401) {
        handleLogout();
        return;
      }
      if (hRes.ok) setHealth(await hRes.json());
      if (bRes.ok) {
        const bJson = await bRes.json();
        setBanks(bJson.bloodBanks || []);
      }
      if (rRes.ok) setReminders(await rRes.json());
      if (sRes.ok) {
        const sJson = await sRes.json();
        setSwaps(sJson.swaps || []);
      }
      setErrorMessage('');
    } catch (err) {
      setErrorMessage(`Could not reach backend API at ${API_BASE}: ${err.message}`);
    }
  }, [token, adminUser, authHeaders, handleLogout]);

  const loadBankInventory = useCallback(
    async (bankId) => {
      if (!token || !adminUser) return;
      try {
        const res = await fetch(`${API_BASE}/admin/inventory?bankId=${bankId}`, {
          headers: authHeaders(),
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to load bank inventory');
        }
        const data = await res.json();
        setBankDetail(data);
        setBankEmailInput(data.bank?.email || '');
        const nextDraft = {};
        for (const item of data.inventory || []) {
          nextDraft[item.blood_group] = String(item.available_units);
        }
        setDraftUnits(nextDraft);
      } catch (err) {
        setErrorMessage(err.message);
      }
    },
    [token, adminUser, authHeaders, handleLogout]
  );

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
    if (adminUser) loadOverview();
  }, [adminUser, loadOverview]);

  useEffect(() => {
    if (adminUser) loadBankInventory(selectedBankId);
  }, [adminUser, selectedBankId, loadBankInventory]);

  useEffect(() => {
    if (adminUser && tab === 'search') {
      runSearch();
    }
  }, [adminUser, tab, runSearch]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
      setAdminUser(data.user);
      setSelectedBankId(data.user.bank_id || 1);
      setCustomBankId(data.user.bank_id || 1);
      setLoginPassword('');
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSaveUnits = async (bloodGroup) => {
    const units = parseInt(draftUnits[bloodGroup] || '0', 10);
    if (Number.isNaN(units) || units < 0) return;
    setSavingGroup(bloodGroup);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/inventory/${encodeURIComponent(bloodGroup)}`, {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ bankId: Number(selectedBankId), available_units: units }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update inventory');
      setStatusMessage(`Updated ${bloodGroup} to ${units} units for ${bankDetail?.bank?.name}.`);
      await Promise.all([loadBankInventory(selectedBankId), loadOverview()]);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setSavingGroup(null);
    }
  };

  const handleSaveBankEmail = async () => {
    const trimmedEmail = bankEmailInput.trim();
    if (!trimmedEmail) {
      setErrorMessage('Please enter a valid email address for the blood bank.');
      return;
    }
    setSavingEmail(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/blood-banks/${Number(selectedBankId)}/email`, {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update blood bank email');
      setStatusMessage(`Updated email for ${bankDetail?.bank?.name || `Bank #${selectedBankId}`} to ${data.email}.`);
      await Promise.all([loadBankInventory(selectedBankId), loadOverview()]);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setSavingEmail(false);
    }
  };

  const handleTriggerReminders = async (targetBankId = null, { useOverrideEmail = false, forceTest = false } = {}) => {
    const trimmedOverride = useOverrideEmail ? customEmail.trim() : '';
    if (useOverrideEmail && !trimmedOverride) {
      setErrorMessage('Please enter the recipient email address first.');
      return;
    }
    setTriggeringReminders(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/send-reminders`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ...(targetBankId ? { bankId: Number(targetBankId) } : {}),
          ...(trimmedOverride ? { overrideEmail: trimmedOverride } : {}),
          ...(forceTest ? { forceTest: true } : {}),
          includeLowStock: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send stock alert reminders');
      const targetNote = trimmedOverride ? ` to ${trimmedOverride}` : '';
      const deliveryNote = data.smtpConfigured
        ? `${data.sentCount ?? 0} delivered via SMTP, ${data.failedCount ?? 0} failed`
        : `${data.simulatedCount ?? data.remindersProcessed} logged as simulated (add SMTP_HOST, SMTP_USER, SMTP_PASS on Render for real inbox delivery)`;
      setStatusMessage(
        `Processed ${data.remindersProcessed} stock alert reminder(s)${targetNote} (${data.staleCount} stale banks, ${data.lowStockCount} low-stock entries) — ${deliveryNote}.`
      );
      await loadOverview();
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setTriggeringReminders(false);
    }
  };

  const handleExecuteSwap = async () => {
    setSubmittingSwap(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/swaps`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromBankId: Number(swapFromBankId),
          toBankId: Number(swapToBankId),
          giveBloodGroup: swapGiveGroup,
          giveUnits: Number(swapGiveUnits),
          receiveBloodGroup: Number(swapReceiveUnits) > 0 ? swapReceiveGroup : null,
          receiveUnits: Number(swapReceiveUnits) || 0,
          notes: swapNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Swap failed');
      setStatusMessage(data.message);
      setSwapNote('');
      await Promise.all([loadBankInventory(selectedBankId), loadOverview()]);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setSubmittingSwap(false);
    }
  };

  if (authChecking) {
    return (
      <div className="login-wrap">
        <div className="login-card">
          <h1>BloodConnect Admin</h1>
          <p>Verifying session...</p>
        </div>
      </div>
    );
  }

  if (!token || !adminUser) {
    return (
      <div className="login-wrap">
        <form className="login-card" onSubmit={handleLogin}>
          <h1>BloodConnect Admin Login</h1>
          <p>Sign in to manage blood bank inventory and send stock alert reminders.</p>

          {loginError && <div className="alert alert-warning">{loginError}</div>}

          <label className="field-label">Username</label>
          <input
            type="text"
            placeholder="admin or bank1"
            value={loginUsername}
            onChange={(e) => setLoginUsername(e.target.value)}
            required
          />

          <label className="field-label">Password</label>
          <input
            type="password"
            placeholder="Enter password"
            value={loginPassword}
            onChange={(e) => setLoginPassword(e.target.value)}
            required
          />

          <button className="btn login-btn" type="submit" disabled={loggingIn}>
            {loggingIn ? 'Signing in...' : 'Sign In'}
          </button>

          <div className="login-hint">
            <div><strong>Network Admin:</strong> <code>admin</code> / <code>bloodconnect123</code></div>
            <div><strong>Bank Staff:</strong> <code>bank1</code>..<code>bank75</code> (or bank email) / <code>staff123</code></div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 32, padding: '0 10px', fontSize: 12 }}
                onClick={() => {
                  setLoginUsername('admin');
                  setLoginPassword('bloodconnect123');
                  setLoginError('');
                }}
              >
                Fill Admin (admin)
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 32, padding: '0 10px', fontSize: 12 }}
                onClick={() => {
                  setLoginUsername('bank1');
                  setLoginPassword('staff123');
                  setLoginError('');
                }}
              >
                Fill Staff (bank1)
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  const isSuperAdmin = adminUser.role === 'super_admin';

  return (
    <div className="layout">
      <header className="topbar">
        <div className="brand">
          <h1>BloodConnect Admin Dashboard</h1>
          <p>
            Signed in as <strong>{adminUser.username}</strong> (
            {isSuperAdmin ? 'Network Super Admin' : `${adminUser.bank_name} Staff`})
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <a
            href="/app"
            className="btn"
            style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
          >
            Open Mobile App (/app)
          </a>
          <button className="btn btn-secondary" onClick={handleLogout}>
            Sign Out
          </button>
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
          <div className="stat-label">Stale Banks (48h+ old)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{reminders?.lowStockAlerts?.length ?? 0}</div>
          <div className="stat-label">Low / Empty Stock Alerts</div>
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
        <button className={`tab-btn ${tab === 'reminders' ? 'active' : ''}`} onClick={() => setTab('reminders')}>
          Stock Alerts &amp; Reminders
        </button>
        <button className={`tab-btn ${tab === 'swaps' ? 'active' : ''}`} onClick={() => setTab('swaps')}>
          Blood Swaps ({swaps.length})
        </button>
        <button className={`tab-btn ${tab === 'search' ? 'active' : ''}`} onClick={() => setTab('search')}>
          Public Search Preview
        </button>
      </nav>

      {tab === 'inventory' && (
        <section className="card">
          <div className="controls-row">
            <select
              value={selectedBankId}
              disabled={!isSuperAdmin}
              onChange={(e) => setSelectedBankId(Number(e.target.value))}
            >
              {banks.map((b) => (
                <option key={b.bank_id} value={b.bank_id}>
                  {b.name} — {b.city} ({b.total_units} units)
                </option>
              ))}
            </select>
          </div>

          {bankDetail?.bank && (
            <div style={{ marginBottom: 14 }}>
              <p style={{ color: '#475569', fontSize: 13, marginTop: 0, marginBottom: 8 }}>
                <strong>{bankDetail.bank.name}</strong> • {bankDetail.bank.address}, {bankDetail.bank.city},{' '}
                {bankDetail.bank.state} • {bankDetail.bank.phone}
              </p>
              <div className="controls-row" style={{ gap: 8, marginBottom: 0 }}>
                <label htmlFor="bank-email-input" style={{ fontSize: 13, color: '#475569', fontWeight: 600 }}>
                  Bank Reminder Email:
                </label>
                <input
                  id="bank-email-input"
                  type="email"
                  value={bankEmailInput}
                  onChange={(e) => setBankEmailInput(e.target.value)}
                  placeholder="Enter real email for this blood bank"
                  style={{ minWidth: 260 }}
                />
                <button
                  className="btn secondary"
                  disabled={savingEmail || !bankEmailInput.trim()}
                  onClick={handleSaveBankEmail}
                >
                  {savingEmail ? 'Saving...' : 'Save Bank Email'}
                </button>
              </div>
            </div>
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

      {tab === 'reminders' && (
        <section className="card">
          <div className="controls-row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>Stock Alert Reminders</h2>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                Send email/log reminders to blood banks with stale updates (48h+) or low blood units (≤ 4 units).
              </p>
            </div>
            <button
              className="btn"
              disabled={triggeringReminders}
              onClick={() => handleTriggerReminders(isSuperAdmin ? null : adminUser.bank_id)}
            >
              {triggeringReminders ? 'Sending...' : 'Send Stock Alert Reminders Now'}
            </button>
          </div>

          <div
            style={{
              marginTop: 14,
              padding: '10px 14px',
              borderRadius: 8,
              fontSize: 13,
              backgroundColor: reminders.smtpConfigured ? '#ecfdf5' : '#fffbeb',
              border: `1px solid ${reminders.smtpConfigured ? '#a7f3d0' : '#fde68a'}`,
              color: reminders.smtpConfigured ? '#065f46' : '#92400e',
            }}
          >
            {reminders.smtpConfigured ? (
              <span>
                <strong>SMTP Configured:</strong> Real reminder emails will be delivered directly to recipient inboxes.
              </span>
            ) : (
              <span>
                <strong>SMTP Not Configured (Simulated Mode):</strong> Demo seed addresses use{' '}
                <code>@example.com</code> and server SMTP credentials are not set yet, so reminders are logged as{' '}
                <code>simulated</code>. To deliver real emails, add <code>SMTP_HOST</code> (e.g.{' '}
                <code>smtp.gmail.com</code>), <code>SMTP_PORT</code> (<code>587</code>), <code>SMTP_USER</code>, and{' '}
                <code>SMTP_PASS</code> (Gmail App Password) in your Render service&apos;s Environment Variables.
              </span>
            )}
          </div>

          <div
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 8,
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>Send Reminder to One Selected Email</h3>
            <p style={{ margin: '0 0 10px', fontSize: 13, color: '#64748b' }}>
              Select a blood bank and enter any single recipient email address to send one reminder only to that email
              (without emailing all other blood banks).
            </p>
            <div className="controls-row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 0 }}>
              <select
                value={customBankId}
                disabled={!isSuperAdmin}
                onChange={(e) => setCustomBankId(Number(e.target.value))}
              >
                {banks.map((b) => (
                  <option key={b.bank_id} value={b.bank_id}>
                    {b.name} — {b.city} ({b.email})
                  </option>
                ))}
              </select>
              <input
                type="email"
                placeholder="Enter recipient email (e.g. target@gmail.com)"
                value={customEmail}
                onChange={(e) => setCustomEmail(e.target.value)}
                style={{ minWidth: 270, flex: 1 }}
              />
              <button
                className="btn"
                disabled={triggeringReminders || !customEmail.trim()}
                onClick={() =>
                  handleTriggerReminders(isSuperAdmin ? Number(customBankId) : adminUser.bank_id, {
                    useOverrideEmail: true,
                    forceTest: true,
                  })
                }
              >
                {triggeringReminders ? 'Sending...' : 'Send Only to This Email'}
              </button>
            </div>
          </div>

          <h3 style={{ fontSize: 15, marginTop: 18 }}>
            Low &amp; Out-of-Stock Alerts ({reminders.lowStockAlerts?.length || 0})
          </h3>
          <div className="table-wrap" style={{ marginBottom: 20 }}>
            <table>
              <thead>
                <tr>
                  <th>Blood Bank</th>
                  <th>City</th>
                  <th>Blood Group</th>
                  <th>Units Left</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(reminders.lowStockAlerts || []).slice(0, 25).map((a) => (
                  <tr key={`${a.bank_id}-${a.blood_group}`}>
                    <td>{a.bank_name}</td>
                    <td>{a.city}</td>
                    <td><span className="group-pill">{a.blood_group}</span></td>
                    <td><strong>{a.available_units}</strong></td>
                    <td>
                      <button
                        className="btn btn-secondary"
                        style={{ height: 32, padding: '0 10px', fontSize: 12 }}
                        disabled={triggeringReminders}
                        onClick={() => handleTriggerReminders(a.bank_id)}
                      >
                        Send Alert
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 style={{ fontSize: 15 }}>Reminder Dispatch History ({reminders.reminders?.length || 0})</h3>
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

      {tab === 'swaps' && (
        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Swap Blood Units Between Blood Banks</h2>
          <div className="controls-row">
            <select value={swapFromBankId} onChange={(e) => setSwapFromBankId(Number(e.target.value))}>
              {banks.map((b) => (
                <option key={b.bank_id} value={b.bank_id}>
                  From: {b.name} ({b.city})
                </option>
              ))}
            </select>
            <select value={swapToBankId} onChange={(e) => setSwapToBankId(Number(e.target.value))}>
              {banks.map((b) => (
                <option key={b.bank_id} value={b.bank_id}>
                  To: {b.name} ({b.city})
                </option>
              ))}
            </select>
          </div>
          <div className="controls-row">
            <select style={{ minWidth: 120, flex: 0 }} value={swapGiveGroup} onChange={(e) => setSwapGiveGroup(e.target.value)}>
              {['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'].map((g) => (
                <option key={g} value={g}>Send {g}</option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              value={swapGiveUnits}
              onChange={(e) => setSwapGiveUnits(e.target.value)}
              placeholder="Send units"
            />
            <select style={{ minWidth: 130, flex: 0 }} value={swapReceiveGroup} onChange={(e) => setSwapReceiveGroup(e.target.value)}>
              {['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'].map((g) => (
                <option key={g} value={g}>Receive {g}</option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              value={swapReceiveUnits}
              onChange={(e) => setSwapReceiveUnits(e.target.value)}
              placeholder="Receive units (0 = transfer)"
            />
            <input
              type="text"
              value={swapNote}
              onChange={(e) => setSwapNote(e.target.value)}
              placeholder="Note (optional)"
            />
            <button className="btn" disabled={submittingSwap} onClick={handleExecuteSwap}>
              {submittingSwap ? 'Swapping...' : 'Execute Swap'}
            </button>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>From Bank</th>
                  <th>To Bank</th>
                  <th>Sent</th>
                  <th>Received</th>
                  <th>Type</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {swaps.map((s) => (
                  <tr key={s.swap_id}>
                    <td>{s.from_bank_name} ({s.from_city})</td>
                    <td>{s.to_bank_name} ({s.to_city})</td>
                    <td><strong>{s.give_units}× {s.give_blood_group}</strong></td>
                    <td>{s.receive_units > 0 ? <strong>{s.receive_units}× {s.receive_blood_group}</strong> : '—'}</td>
                    <td>{s.swap_type}</td>
                    <td>{new Date(s.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
    </div>
  );
}
