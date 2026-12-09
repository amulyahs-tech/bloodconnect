import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SHADOWS } from '../constants/theme';
import { fetchPublicAlerts, getPublicAlertsInstant } from '../services/api';
import { formatReadableDate } from '../utils/formatters';

export default function AlertsScreen() {
  const [alertData, setAlertData] = useState(() => getPublicAlertsInstant());
  const [refreshing, setRefreshing] = useState(false);

  const loadAlerts = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const data = await fetchPublicAlerts();
      setAlertData(data);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAlerts(false);
    }, [loadAlerts])
  );

  useEffect(() => {
    const timer = setInterval(() => {
      loadAlerts(false);
    }, 30 * 60 * 1000);
    return () => clearInterval(timer);
  }, [loadAlerts]);

  const alertsList = alertData.alerts || [];
  const lowAlerts = alertData.lowStockAlerts || [];
  const staleBanks = alertData.staleBanks || [];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAlerts(true)} colors={[COLORS.primary]} />}
    >
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Freshness Validation Guide</Text>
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
        <Text style={styles.cardTitle}>Admin Alert Messages ({alertsList.length})</Text>
        {alertsList.length === 0 ? (
          <Text style={styles.emptyText}>
            No alert broadcasts from the Admin Dashboard yet.
          </Text>
        ) : (
          alertsList.slice(0, 12).map((log) => (
            <View key={log.reminder_id} style={styles.row}>
              <View style={styles.rowTop}>
                <Text style={styles.bankName} numberOfLines={1}>{log.bank_name}</Text>
                <Text style={styles.cityTag}>{log.city}</Text>
              </View>
              <Text style={styles.msgText}>{log.message}</Text>
              <Text style={styles.timeText}>{formatReadableDate(log.sent_at)}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Low Blood Stock Notices ({lowAlerts.length})</Text>
        {lowAlerts.slice(0, 8).map((item) => (
          <View key={`${item.bank_id}-${item.blood_group}`} style={styles.row}>
            <View style={styles.rowTop}>
              <Text style={styles.bankName} numberOfLines={1}>{item.bank_name}</Text>
              <View style={styles.groupBadge}>
                <Text style={styles.groupBadgeText}>
                  {item.blood_group}: {item.available_units}u
                </Text>
              </View>
            </View>
            <Text style={styles.timeText}>{item.city}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Stale Data Notices ({staleBanks.length})</Text>
        {staleBanks.slice(0, 6).map((bank) => (
          <View key={bank.bank_id} style={styles.row}>
            <View style={styles.rowTop}>
              <Text style={styles.bankName} numberOfLines={1}>{bank.name}</Text>
              <View style={styles.staleBadge}>
                <Text style={styles.staleBadgeText}>🔴 {Math.round(bank.stale_hours / 24)}d old</Text>
              </View>
            </View>
            <Text style={styles.timeText}>{bank.city}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Important Notice</Text>
        <Text style={styles.bullet}>• Zero-login public app — contact the blood bank directly to confirm stock before visiting.</Text>
        <Text style={styles.bullet}>• Stock updates and alert reminders are managed securely by staff in the Admin Dashboard.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 32 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 6 },
  ruleRow: {
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  ruleText: { fontSize: 13, fontWeight: '700' },
  emptyText: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18 },
  row: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.surfaceMuted },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  bankName: { fontSize: 13, fontWeight: '700', color: COLORS.text, flex: 1, minWidth: 0 },
  cityTag: { fontSize: 11, fontWeight: '600', color: COLORS.primary },
  msgText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 3 },
  timeText: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  groupBadge: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  groupBadgeText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  staleBadge: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  staleBadgeText: { fontSize: 11, fontWeight: '700', color: COLORS.danger },
  bullet: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 18, marginTop: 4 },
});
