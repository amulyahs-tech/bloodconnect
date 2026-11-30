import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import seedData from '../data/seedData.json';
import { BLOOD_GROUPS } from '../constants/theme';

const API_URL_STORAGE_KEY = 'bloodconnect_api_base_url';
const LOCAL_INVENTORY_KEY = 'bloodconnect_local_inventory_v1';
const LOCAL_REMINDERS_KEY = 'bloodconnect_local_reminders_v1';

export function getDefaultApiUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    if (window.location.port === '8081' || window.location.port === '19006') {
      return 'http://localhost:4000/api';
    }
    return `${window.location.origin}/api`;
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000/api';
  }
  return 'http://localhost:4000/api';
}

let cachedBaseUrl = null;
let lastSourceMode = 'offline';

export function getLastSourceMode() {
  return lastSourceMode;
}

export async function getApiBaseUrl() {
  if (cachedBaseUrl) return cachedBaseUrl;
  try {
    const saved = await AsyncStorage.getItem(API_URL_STORAGE_KEY);
    cachedBaseUrl = saved || getDefaultApiUrl();
  } catch {
    cachedBaseUrl = getDefaultApiUrl();
  }
  return cachedBaseUrl;
}

export async function setApiBaseUrl(url) {
  const cleaned = String(url || '').trim().replace(/\/+$/, '');
  cachedBaseUrl = cleaned || getDefaultApiUrl();
  await AsyncStorage.setItem(API_URL_STORAGE_KEY, cachedBaseUrl);
  return cachedBaseUrl;
}

async function fetchJson(path, options = {}, timeoutMs = 2800) {
  const baseUrl = await getApiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    lastSourceMode = 'live';
    return data;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function getLocalInventory() {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_INVENTORY_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage read error
  }
  return seedData.inventory;
}

async function saveLocalInventory(inventory) {
  try {
    await AsyncStorage.setItem(LOCAL_INVENTORY_KEY, JSON.stringify(inventory));
  } catch {
    // ignore storage write error
  }
}

async function getLocalReminders() {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_REMINDERS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

async function saveLocalReminders(reminders) {
  try {
    await AsyncStorage.setItem(LOCAL_REMINDERS_KEY, JSON.stringify(reminders));
  } catch {
    // ignore
  }
}

export async function checkBackendHealth() {
  try {
    const data = await fetchJson('/health', {}, 2500);
    return { reachable: true, ...data };
  } catch (err) {
    lastSourceMode = 'offline';
    const inv = await getLocalInventory();
    return {
      reachable: false,
      status: 'offline-fallback',
      mode: 'zero-login',
      error: err.message,
      stats: {
        bloodBanks: seedData.banks.length,
        inventoryRecords: inv.length,
        totalUnitsRecorded: inv.reduce((sum, r) => sum + Number(r.available_units || 0), 0),
      },
    };
  }
}

export async function fetchCities() {
  try {
    const data = await fetchJson('/cities');
    return data.cities;
  } catch {
    lastSourceMode = 'offline';
    const map = new Map();
    for (const b of seedData.banks) {
      const key = `${b.city}|${b.state}`;
      if (!map.has(key)) {
        map.set(key, { city: b.city, state: b.state, bankCount: 0 });
      }
      map.get(key).bankCount += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.city.localeCompare(b.city));
  }
}

export async function searchBlood({ city = '', group = 'ALL', onlyAvailable = false, freshness = 'all' } = {}) {
  const params = new URLSearchParams();
  if (city && city !== 'All') params.set('city', city);
  if (group && group !== 'ALL') params.set('group', group);
  if (onlyAvailable) params.set('onlyAvailable', 'true');
  if (freshness && freshness !== 'all') params.set('freshness', freshness);

  try {
    return await fetchJson(`/search?${params.toString()}`);
  } catch {
    lastSourceMode = 'offline';
    const inv = await getLocalInventory();
    const bankMap = new Map(seedData.banks.map((b) => [b.bank_id, b]));
    const cityLower = city.trim().toLowerCase();

    const results = inv
      .map((item) => {
        const bank = bankMap.get(item.bank_id);
        if (!bank) return null;
        return {
          inventory_id: item.inventory_id,
          bank_id: item.bank_id,
          bank_name: bank.name,
          city: bank.city,
          state: bank.state,
          address: bank.address,
          phone: bank.phone,
          email: bank.email,
          blood_group: item.blood_group,
          available_units: Number(item.available_units),
          last_update_timestamp: item.last_update_timestamp,
        };
      })
      .filter(Boolean)
      .filter((r) => {
        if (cityLower && cityLower !== 'all') {
          const hit =
            r.city.toLowerCase().includes(cityLower) ||
            r.state.toLowerCase().includes(cityLower) ||
            r.bank_name.toLowerCase().includes(cityLower);
          if (!hit) return false;
        }
        if (group && group !== 'ALL' && r.blood_group !== group) {
          return false;
        }
        if (onlyAvailable && r.available_units <= 0) {
          return false;
        }
        if (freshness && freshness !== 'all') {
          const ageHours = Math.max(0, (Date.now() - new Date(r.last_update_timestamp).getTime()) / 3600000);
          const level = ageHours <= 48 ? 'green' : ageHours <= 96 ? 'yellow' : 'red';
          if (level !== freshness) return false;
        }
        return true;
      })
      .sort((a, b) => b.available_units - a.available_units || a.bank_name.localeCompare(b.bank_name));

    return {
      count: results.length,
      disclaimer:
        'Recorded inventory only. Contact the blood bank directly to confirm physical availability before making arrangements.',
      results,
    };
  }
}

export async function fetchBloodBanks({ city = '', q = '' } = {}) {
  const params = new URLSearchParams();
  if (city && city !== 'All') params.set('city', city);
  if (q.trim()) params.set('q', q.trim());

  try {
    return await fetchJson(`/blood-banks?${params.toString()}`);
  } catch {
    lastSourceMode = 'offline';
    const inv = await getLocalInventory();
    const qLower = q.trim().toLowerCase();
    const cityLower = city.trim().toLowerCase();

    const grouped = new Map();
    for (const item of inv) {
      const cur = grouped.get(item.bank_id) || { total: 0, latest: null };
      cur.total += Number(item.available_units || 0);
      if (!cur.latest || item.last_update_timestamp > cur.latest) {
        cur.latest = item.last_update_timestamp;
      }
      grouped.set(item.bank_id, cur);
    }

    const filtered = seedData.banks
      .filter((b) => {
        if (cityLower && cityLower !== 'all' && !b.city.toLowerCase().includes(cityLower)) {
          return false;
        }
        if (qLower) {
          return (
            b.name.toLowerCase().includes(qLower) ||
            b.city.toLowerCase().includes(qLower) ||
            b.address.toLowerCase().includes(qLower)
          );
        }
        return true;
      })
      .map((b) => {
        const stats = grouped.get(b.bank_id) || { total: 0, latest: null };
        return {
          ...b,
          total_units: stats.total,
          latest_update: stats.latest,
        };
      })
      .sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));

    return { count: filtered.length, bloodBanks: filtered };
  }
}

export async function fetchBankDetail(bankId) {
  try {
    return await fetchJson(`/blood-banks/${bankId}`);
  } catch {
    lastSourceMode = 'offline';
    const bank = seedData.banks.find((b) => b.bank_id === Number(bankId));
    if (!bank) throw new Error('Blood bank not found');
    const inv = await getLocalInventory();
    const order = new Map(BLOOD_GROUPS.map((g, i) => [g, i]));
    const bankInventory = inv
      .filter((r) => r.bank_id === Number(bankId))
      .sort((a, b) => (order.get(a.blood_group) ?? 99) - (order.get(b.blood_group) ?? 99));
    return { bank, inventory: bankInventory };
  }
}

export async function updateBankInventory({ bankId, bloodGroup, availableUnits }) {
  const encodedGroup = encodeURIComponent(bloodGroup);
  try {
    return await fetchJson(`/admin/inventory/${encodedGroup}`, {
      method: 'PUT',
      body: JSON.stringify({
        bankId: Number(bankId),
        available_units: Number(availableUnits),
      }),
    });
  } catch {
    lastSourceMode = 'offline';
    const inv = await getLocalInventory();
    const nowIso = new Date().toISOString();
    let updatedRecord = null;
    const next = inv.map((item) => {
      if (item.bank_id === Number(bankId) && item.blood_group === bloodGroup) {
        updatedRecord = {
          ...item,
          available_units: Number(availableUnits),
          last_update_timestamp: nowIso,
        };
        return updatedRecord;
      }
      return item;
    });
    if (!updatedRecord) {
      updatedRecord = {
        inventory_id: next.length + 1,
        bank_id: Number(bankId),
        blood_group: bloodGroup,
        available_units: Number(availableUnits),
        last_update_timestamp: nowIso,
      };
      next.push(updatedRecord);
    }
    await saveLocalInventory(next);
    return { message: 'Updated in local device store (backend offline)', record: updatedRecord };
  }
}

export async function fetchReminders() {
  try {
    return await fetchJson('/admin/reminders?limit=50');
  } catch {
    lastSourceMode = 'offline';
    const inv = await getLocalInventory();
    const latestMap = new Map();
    for (const item of inv) {
      const prev = latestMap.get(item.bank_id);
      if (!prev || item.last_update_timestamp > prev) {
        latestMap.set(item.bank_id, item.last_update_timestamp);
      }
    }

    const nowMs = Date.now();
    const threshold = 24;
    const staleBanks = seedData.banks
      .map((b) => {
        const latest = latestMap.get(b.bank_id);
        const hours = latest ? Math.max(0, (nowMs - new Date(latest).getTime()) / 3600000) : 9999;
        return {
          ...b,
          latest_update: latest || null,
          stale_hours: Number(hours.toFixed(1)),
        };
      })
      .filter((b) => b.stale_hours >= threshold)
      .sort((a, b) => b.stale_hours - a.stale_hours);

    const reminders = await getLocalReminders();
    return {
      staleThresholdHours: threshold,
      staleBanksCount: staleBanks.length,
      staleBanks,
      reminders,
    };
  }
}

export async function triggerReminderCheck() {
  try {
    return await fetchJson('/internal/send-reminders', {
      method: 'POST',
      body: JSON.stringify({}),
    }, 5000);
  } catch {
    lastSourceMode = 'offline';
    const data = await fetchReminders();
    const nowIso = new Date().toISOString();
    const existing = await getLocalReminders();
    const newEntries = data.staleBanks.map((b, idx) => ({
      reminder_id: existing.length + idx + 1,
      bank_id: b.bank_id,
      bank_name: b.name,
      city: b.city,
      email: b.email,
      stale_hours: b.stale_hours,
      status: 'simulated-local',
      message: `Local reminder check logged for ${b.name} (${b.stale_hours}h stale)`,
      sent_at: nowIso,
    }));
    const merged = [...newEntries.reverse(), ...existing].slice(0, 100);
    await saveLocalReminders(merged);
    return {
      checkedAt: nowIso,
      thresholdHours: 24,
      staleCount: data.staleBanks.length,
      remindersProcessed: newEntries.length,
      smtpConfigured: false,
    };
  }
}
