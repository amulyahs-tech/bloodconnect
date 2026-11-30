import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SHADOWS } from '../constants/theme';
import {
  checkBackendHealth,
  fetchReminders,
  getApiBaseUrl,
  setApiBaseUrl,
  triggerReminderCheck,
} from '../services/api';
import { formatReadableDate } from '../utils/formatters';

export default function RemindersScreen() {
  const [apiUrlInput, setApiUrlInput] = useState('');
  const [health, setHealth] = useState(null);
  const [reminderData, setReminderData] = useState({ staleBanks: [], reminders: [], staleThresholdHours: 24 });
  const [loading, setLoading] = useState(true);
  const [runningCheck, setRunningCheck] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const currentUrl = await getApiBaseUrl();
      setApiUrlInput(currentUrl);
      const [h, r] = await Promise.all([checkBackendHealth(), fetchReminders()]);
      setHealth(h);
      setReminderData(r);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const handleSaveApiUrl = async () => {
    await setApiBaseUrl(apiUrlInput);
    await loadAll();
  };

  const handleTriggerReminders = async () => {
    setRunningCheck(true);
    try {
      const res = await triggerReminderCheck();
      await loadAll();
      const summary = `Detected ${res.staleCount} stale blood bank(s). Logged ${res.remindersProcessed} reminder(s).`;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert(summary);
      } else {
        Alert.alert('Reminder Check Complete', summary);
      }
    } catch (err) {
      const msg = err.message || 'Failed to process reminders';
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert(msg);
      } else {
        Alert.alert('Reminder Error', msg);
      }
    } finally {
      setRunningCheck(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadAll} colors={[COLORS.primary]} />}
    >
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Backend Connection & System Health</Text>
          <View style={[styles.statusBadge, health?.reachable ? styles.statusLive : styles.statusOffline]}>
            <Text style={[styles.statusText, { color: health?.reachable ? COLORS.success : COLORS.info }]}>
              {health?.reachable ? 'Live API Connected' : 'Offline Seed Mode'}
            </Text>
          </View>
        </View>
        <Text style={styles.helperText}>
          Point to your Express backend (use your computer LAN IP for Expo Go on Android, e.g. http://192.168.1.10:4000/api).
        </Text>
        <View style={styles.urlRow}>
          <TextInput
            style={styles.urlInput}
            value={apiUrlInput}
            onChangeText={setApiUrlInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="http://10.0.2.2:4000/api"
          />
          <TouchableOpacity style={styles.connectBtn} onPress={handleSaveApiUrl}>
            <Text style={styles.connectBtnText}>Test</Text>
          </TouchableOpacity>
        </View>
        {health?.stats && (
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{health.stats.bloodBanks}</Text>
              <Text style={styles.statLbl}>Blood Banks</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{health.stats.inventoryRecords}</Text>
              <Text style={styles.statLbl}>Stock Rows</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{health.stats.totalUnitsRecorded}</Text>
              <Text style={styles.statLbl}>Total Units</Text>
            </View>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.cardTitle}>Stale Inventory Alerts</Text>
            <Text style={styles.helperText}>
              {reminderData.staleBanks?.length || 0} banks not updated in {reminderData.staleThresholdHours || 24}h+
            </Text>
          </View>
          <TouchableOpacity
            style={styles.triggerBtn}
            disabled={runningCheck}
            onPress={handleTriggerReminders}
          >
            {runningCheck ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <>
                <Ionicons name="notifications" size={15} color="#FFF" />
                <Text style={styles.triggerBtnText}>Send Reminders</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {(reminderData.staleBanks || []).slice(0, 6).map((bank) => (
          <View key={bank.bank_id} style={styles.staleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.staleName}>{bank.name}</Text>
              <Text style={styles.staleMeta}>{bank.city} • {bank.email}</Text>
            </View>
            <View style={styles.staleBadge}>
              <Text style={styles.staleBadgeText}>{Math.round(bank.stale_hours)}h old</Text>
            </View>
          </View>
        ))}
        {(reminderData.staleBanks?.length || 0) > 6 && (
          <Text style={styles.moreText}>+ {reminderData.staleBanks.length - 6} more stale blood banks</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Reminder Dispatch History</Text>
        {(reminderData.reminders || []).length === 0 ? (
          <Text style={styles.emptyLog}>
            No reminders dispatched yet. Tap "Send Reminders" above or wait for the scheduled node-cron job.
          </Text>
        ) : (
          (reminderData.reminders || []).slice(0, 12).map((log) => (
            <View key={log.reminder_id} style={styles.logRow}>
              <View style={styles.logTop}>
                <Text style={styles.logBank}>{log.bank_name}</Text>
                <Text style={styles.logStatus}>{log.status}</Text>
              </View>
              <Text style={styles.logMsg}>{log.message}</Text>
              <Text style={styles.logTime}>{formatReadableDate(log.sent_at)}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Freshness Validation Rules</Text>
        <Text style={styles.bullet}>• 🟢 Green: Data updated within 2 days (≤ 48 hours).</Text>
        <Text style={styles.bullet}>• 🟡 Yellow: Data is 2–4 days old (48–96 hours).</Text>
        <Text style={styles.bullet}>• 🔴 Red: Data is more than 4 days old (&gt; 96 hours).</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Project Scope & Disclaimers</Text>
        <Text style={styles.bullet}>• Zero-login public & staff access enabled across the mobile app.</Text>
        <Text style={styles.bullet}>• Displays recorded inventory information; does not verify physical blood availability.</Text>
        <Text style={styles.bullet}>• Contact the blood bank directly before making medical arrangements.</Text>
        <Text style={styles.bullet}>• Does not replace medical advice, blood bank screening, or regulatory processes.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusLive: { backgroundColor: COLORS.successBg },
  statusOffline: { backgroundColor: COLORS.infoBg },
  statusText: { fontSize: 11, fontWeight: '700' },
  helperText: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17 },
  urlRow: { flexDirection: 'row', marginTop: 10, gap: 8 },
  urlInput: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
    fontSize: 13,
    color: COLORS.text,
  },
  connectBtn: {
    backgroundColor: COLORS.text,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  connectBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  statsRow: { flexDirection: 'row', marginTop: 14, gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  statVal: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  statLbl: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  triggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 6,
  },
  triggerBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  staleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  staleName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  staleMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  staleBadge: { backgroundColor: COLORS.dangerBg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  staleBadgeText: { fontSize: 11, fontWeight: '700', color: COLORS.danger },
  moreText: { fontSize: 12, color: COLORS.textMuted, fontStyle: 'italic', marginTop: 8 },
  emptyLog: { fontSize: 13, color: COLORS.textMuted, marginTop: 8, lineHeight: 19 },
  logRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  logTop: { flexDirection: 'row', justifyContent: 'space-between' },
  logBank: { fontSize: 13, fontWeight: '700', color: COLORS.text, flex: 1 },
  logStatus: { fontSize: 11, fontWeight: '700', color: COLORS.info, textTransform: 'uppercase' },
  logMsg: { fontSize: 12, color: COLORS.textSecondary, marginTop: 3 },
  logTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  bullet: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 19, marginTop: 4 },
});
