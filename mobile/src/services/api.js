import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import seedData from '../data/seedData.json';
import { BLOOD_GROUPS } from '../constants/theme';

const API_URL_STORAGE_KEY = 'bloodconnect_api_base_url';
const LOCAL_INVENTORY_KEY = 'bloodconnect_local_inventory_v1';
const LOCAL_SWAPS_KEY = 'bloodconnect_local_swaps_v1';
const PRODUCTION_API_URL = 'https://bloodconnect-h6f9.onrender.com/api';

const SEED_SNAPSHOT_MAX_MS = seedData.inventory.reduce((max, item) => {
  const ms = new Date(item.last_update_timestamp).getTime();
  return Number.isNaN(ms) ? max : Math.max(max, ms);
}, 0);
const INITIAL_SEED_NOW_MS = Date.now();
const NORMALIZED_SEED_INVENTORY = seedData.inventory.map((item) => {
  const ms = new Date(item.last_update_timestamp).getTime();
  if (Number.isNaN(ms) || SEED_SNAPSHOT_MAX_MS <= 0) return item;
  const ageMs = Math.max(0, SEED_SNAPSHOT_MAX_MS - ms) + 3600000;
  return {
    ...item,
    last_update_timestamp: new Date(INITIAL_SEED_NOW_MS - ageMs).toISOString(),
  };
});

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
  return PRODUCTION_API_URL;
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
    if (
      saved &&
      Platform.OS !== 'web' &&
      (saved.includes('10.0.2.2') || saved.includes('localhost') || saved.includes('127.0.0.1'))
    ) {
      cachedBaseUrl = getDefaultApiUrl();
      await AsyncStorage.setItem(API_URL_STORAGE_KEY, cachedBaseUrl);
    } else {
      cachedBaseUrl = saved || getDefaultApiUrl();
    }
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

async function fetchJson(path, options = {}, timeoutMs = 25000) {
  const baseUrl = await getApiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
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
    if (raw) {
      const parsed = JSON.parse(raw);
      const maxMs = Array.isArray(parsed)
        ? parsed.reduce((m, r) => Math.max(m, new Date(r.last_update_timestamp || 0).getTime() || 0), 0)
        : 0;
      if (maxMs > 0 && Date.now() - maxMs <= 5 * 24 * 3600 * 1000) {
        return parsed;
      }
    }
  } catch {
    // ignore storage read error
  }
  return NORMALIZED_SEED_INVENTORY;
}

async function saveLocalInventory(inventory) {
  try {
    await AsyncStorage.setItem(LOCAL_INVENTORY_KEY, JSON.stringify(inventory));
  } catch {
    // ignore storage write error
  }
}

export async function checkBackendHealth() {
  try {
    const data = await fetchJson('/health', {}, 25000);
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

export function getCitiesInstant() {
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

export function searchBloodInstant({ city = '', group = 'ALL', onlyAvailable = false, freshness = 'all' } = {}) {
  const bankMap = new Map(seedData.banks.map((b) => [b.bank_id, b]));
  const cityLower = city.trim().toLowerCase();

  return NORMALIZED_SEED_INVENTORY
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
}

export function getBloodBanksInstant({ city = '', q = '' } = {}) {
  const qLower = q.trim().toLowerCase();
  const cityLower = city.trim().toLowerCase();
  const grouped = new Map();
  for (const item of NORMALIZED_SEED_INVENTORY) {
    const cur = grouped.get(item.bank_id) || { total: 0, latest: null };
    cur.total += Number(item.available_units || 0);
    if (!cur.latest || item.last_update_timestamp > cur.latest) {
      cur.latest = item.last_update_timestamp;
    }
    grouped.set(item.bank_id, cur);
  }
  return seedData.banks
    .filter((b) => {
      if (cityLower && cityLower !== 'all' && !b.city.toLowerCase().includes(cityLower)) return false;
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
      return { ...b, total_units: stats.total, latest_update: stats.latest };
    })
    .sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
}

export async function fetchCities() {
  try {
    const data = await fetchJson('/cities');
    return data.cities;
  } catch {
    lastSourceMode = 'offline';
    return getCitiesInstant();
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

async function getLocalSwaps() {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_SWAPS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

async function saveLocalSwaps(swaps) {
  try {
    await AsyncStorage.setItem(LOCAL_SWAPS_KEY, JSON.stringify(swaps));
  } catch {
    // ignore
  }
}

export async function fetchSwaps(limit = 30) {
  try {
    return await fetchJson(`/swaps?limit=${limit}`);
  } catch {
    lastSourceMode = 'offline';
    const swaps = await getLocalSwaps();
    return { count: swaps.length, swaps };
  }
}

export async function executeBloodSwap({
  fromBankId,
  toBankId,
  giveBloodGroup,
  giveUnits,
  receiveBloodGroup = null,
  receiveUnits = 0,
  notes = '',
}) {
  try {
    return await fetchJson('/swaps', {
      method: 'POST',
      body: JSON.stringify({
        fromBankId: Number(fromBankId),
        toBankId: Number(toBankId),
        giveBloodGroup,
        giveUnits: Number(giveUnits),
        receiveBloodGroup: Number(receiveUnits) > 0 ? receiveBloodGroup : null,
        receiveUnits: Number(receiveUnits) || 0,
        notes,
      }),
    }, 25000);
  } catch (err) {
    if (err.message && !err.message.includes('Network') && !err.message.includes('AbortError') && !err.message.includes('fetch')) {
      throw err;
    }
    lastSourceMode = 'offline';
    const fromId = Number(fromBankId);
    const toId = Number(toBankId);
    const gUnits = Number(giveUnits);
    const rUnits = Number(receiveUnits) || 0;

    if (fromId === toId) throw new Error('Source and partner blood banks must be different.');

    const fromBank = seedData.banks.find((b) => b.bank_id === fromId);
    const toBank = seedData.banks.find((b) => b.bank_id === toId);
    if (!fromBank || !toBank) throw new Error('Blood bank not found.');

    const inv = await getLocalInventory();
    const fromGive = inv.find((i) => i.bank_id === fromId && i.blood_group === giveBloodGroup);
    const fromAvail = Number(fromGive?.available_units || 0);
    if (fromAvail < gUnits) {
      throw new Error(`Insufficient ${giveBloodGroup} stock at ${fromBank.name} (${fromAvail} available).`);
    }

    if (rUnits > 0) {
      if (!receiveBloodGroup) throw new Error('Select a blood group to receive.');
      const toRecv = inv.find((i) => i.bank_id === toId && i.blood_group === receiveBloodGroup);
      const toAvail = Number(toRecv?.available_units || 0);
      if (toAvail < rUnits) {
        throw new Error(`Insufficient ${receiveBloodGroup} stock at ${toBank.name} (${toAvail} available).`);
      }
    }

    const nowIso = new Date().toISOString();
    const adjust = (list, bankId, group, delta) => {
      let found = false;
      const updated = list.map((item) => {
        if (item.bank_id === bankId && item.blood_group === group) {
          found = true;
          return {
            ...item,
            available_units: Math.max(0, Number(item.available_units || 0) + delta),
            last_update_timestamp: nowIso,
          };
        }
        return item;
      });
      if (!found && delta > 0) {
        updated.push({
          inventory_id: updated.length + 1,
          bank_id: bankId,
          blood_group: group,
          available_units: delta,
          last_update_timestamp: nowIso,
        });
      }
      return updated;
    };

    let nextInv = adjust(inv, fromId, giveBloodGroup, -gUnits);
    nextInv = adjust(nextInv, toId, giveBloodGroup, gUnits);
    if (rUnits > 0) {
      nextInv = adjust(nextInv, toId, receiveBloodGroup, -rUnits);
      nextInv = adjust(nextInv, fromId, receiveBloodGroup, rUnits);
    }
    await saveLocalInventory(nextInv);

    const existingSwaps = await getLocalSwaps();
    const swap = {
      swap_id: existingSwaps.length + 1,
      from_bank_id: fromId,
      from_bank_name: fromBank.name,
      from_city: fromBank.city,
      to_bank_id: toId,
      to_bank_name: toBank.name,
      to_city: toBank.city,
      give_blood_group: giveBloodGroup,
      give_units: gUnits,
      receive_blood_group: rUnits > 0 ? receiveBloodGroup : null,
      receive_units: rUnits,
      swap_type: rUnits > 0 ? 'swap' : 'transfer',
      notes,
      status: 'completed',
      created_at: nowIso,
    };
    await saveLocalSwaps([swap, ...existingSwaps].slice(0, 100));
    return { message: 'Swap completed in local store', swap };
  }
}

export function getPublicAlertsInstant() {
  const bankMap = new Map(seedData.banks.map((b) => [b.bank_id, b]));
  const latestMap = new Map();
  const lowStockAlerts = [];

  for (const item of NORMALIZED_SEED_INVENTORY) {
    const prev = latestMap.get(item.bank_id);
    if (!prev || item.last_update_timestamp > prev) {
      latestMap.set(item.bank_id, item.last_update_timestamp);
    }
    if (Number(item.available_units || 0) <= 4) {
      const bank = bankMap.get(item.bank_id);
      if (bank) {
        lowStockAlerts.push({
          bank_id: item.bank_id,
          bank_name: bank.name,
          city: bank.city,
          blood_group: item.blood_group,
          available_units: Number(item.available_units || 0),
          last_update_timestamp: item.last_update_timestamp,
        });
      }
    }
  }

  const nowMs = Date.now();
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
    .filter((b) => b.stale_hours >= 48)
    .sort((a, b) => b.stale_hours - a.stale_hours);

  return {
    staleThresholdHours: 48,
    lowUnitsThreshold: 4,
    staleBanksCount: staleBanks.length,
    lowStockAlertsCount: lowStockAlerts.length,
    staleBanks,
    lowStockAlerts: lowStockAlerts.sort((a, b) => a.available_units - b.available_units),
    alerts: [],
  };
}

export async function fetchPublicAlerts() {
  try {
    return await fetchJson('/alerts');
  } catch {
    lastSourceMode = 'offline';
    return getPublicAlertsInstant();
  }
}
