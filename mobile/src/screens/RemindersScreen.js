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
  const [reminderData, setReminderData] = useState({ staleBanks: [], reminders: [], staleThresholdHours: 48 });
  const [loading, setLoading] = useState(true);
  const [runningCheck, setRunningCheck] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);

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
      const summary = `Checked ${res.staleCount} stale bank(s). Logged ${res.remindersProcessed} reminder(s).`;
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
        <Text style={styles.cardTitle}>Freshness Validation Rules</Text>
        <View style={[styles.ruleRow, { backgroundColor: COLORS.successBg, borderColor: COLORS.successBorder }]}>
          <Text style={[styles.ruleText, { color: COLORS.success }]}>🟢 Green: Updated within 2 days</Text>
        </View>
        <View style={[styles.ruleRow, { backgroundColor: COLORS.warningBg, borderColor: COLORS.warningBorder }]}>
          <Text style={[styles.ruleText, { color: COLORS.warning }]}>🟡 Yellow: 2–4 days old</Text>
        </View>
        <View style={[styles.ruleRow, { backgroundColor: COLORS.dangerBg, borderColor: COLORS.dangerBorder }]}>
          <Text style={[styles.ruleText, { color: COLORS.danger }]}>🔴 Red: More than 4 days old</Text>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.cardTitle}>Stale Stock Alerts</Text>
            <Text style={styles.helperText}>
              {reminderData.staleBanks?.length || 0} blood bank(s) need an inventory refresh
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
                <Ionicons name="notifications-outline" size={15} color="#FFF" />
                <Text style={styles.triggerBtnText}>Send Reminders</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {(reminderData.staleBanks || []).slice(0, 5).map((bank) => (
          <View key={bank.bank_id} style={styles.staleRow}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
              <Text style={styles.staleName} numberOfLines={1}>{bank.name}</Text>
              <Text style={styles.staleMeta} numberOfLines={1}>{bank.city}</Text>
            </View>
            <View style={styles.staleBadge}>
              <Text style={styles.staleBadgeText}>{Math.round(bank.stale_hours / 24)}d old</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Recent Reminders ({reminderData.reminders?.length || 0})</Text>
        {(reminderData.reminders || []).length === 0 ? (
          <Text style={styles.emptyLog}>
            No reminders sent yet. Tap "Send Reminders" above to notify stale blood banks.
          </Text>
        ) : (
          (reminderData.reminders || []).slice(0, 8).map((log) => (
            <View key={log.reminder_id} style={styles.logRow}>
              <View style={styles.logTop}>
                <Text style={styles.logBank} numberOfLines={1}>{log.bank_name}</Text>
                <Text style={styles.logStatus}>{log.status}</Text>
              </View>
              <Text style={styles.logTime}>{formatReadableDate(log.sent_at)}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <TouchableOpacity
          style={styles.cardHeader}
          onPress={() => setShowServerConfig((v) => !v)}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.cardTitle}>Server Connection</Text>
            <Text style={styles.helperText}>
              {health?.reachable ? 'Connected to live server' : 'Using offline data'}
            </Text>
          </View>
          <Ionicons
            name={showServerConfig ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={COLORS.textSecondary}
          />
        </TouchableOpacity>

        {showServerConfig && (
          <View style={{ marginTop: 8 }}>
            <View style={styles.urlRow}>
              <TextInput
                style={styles.urlInput}
                value={apiUrlInput}
                onChangeText={setApiUrlInput}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://your-server.onrender.com/api"
              />
              <TouchableOpacity style={styles.connectBtn} onPress={handleSaveApiUrl}>
                <Text style={styles.connectBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Important Notice</Text>
        <Text style={styles.bullet}>• Zero-login public &amp; swap access enabled.</Text>
        <Text style={styles.bullet}>• Displays recorded inventory only; call the blood bank before visiting.</Text>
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
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  helperText: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  ruleRow: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  ruleText: { fontSize: 13, fontWeight: '700' },
  triggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  triggerBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  staleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  staleName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  staleMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  staleBadge: { backgroundColor: COLORS.dangerBg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  staleBadgeText: { fontSize: 11, fontWeight: '700', color: COLORS.danger },
  emptyLog: { fontSize: 12, color: COLORS.textMuted, marginTop: 8, lineHeight: 18 },
  logRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.surfaceMuted },
  logTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  logBank: { fontSize: 13, fontWeight: '700', color: COLORS.text, flex: 1, minWidth: 0 },
  logStatus: { fontSize: 11, fontWeight: '700', color: COLORS.primary, textTransform: 'uppercase' },
  logTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  urlRow: { flexDirection: 'row', gap: 8 },
  urlInput: {
    flex: 1,
    minWidth: 0,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 10,
    fontSize: 13,
    color: COLORS.text,
  },
  connectBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  connectBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  bullet: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 18, marginTop: 4 },
});
