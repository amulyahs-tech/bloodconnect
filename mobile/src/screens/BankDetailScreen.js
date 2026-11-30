import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SHADOWS } from '../constants/theme';
import { fetchBankDetail } from '../services/api';
import { dialPhone, formatReadableDate, getFreshnessInfo, getStockBadge, sendEmail } from '../utils/formatters';
import BloodGroupBadge from '../components/BloodGroupBadge';
import DisclaimerBanner from '../components/DisclaimerBanner';

export default function BankDetailScreen({ route, navigation }) {
  const { bankId } = route.params;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchBankDetail(bankId);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [bankId]);

  useFocusEffect(
    useCallback(() => {
      loadDetail();
    }, [loadDetail])
  );

  if (loading || !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  const { bank, inventory } = data;
  const totalUnits = inventory.reduce((sum, item) => sum + Number(item.available_units || 0), 0);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.profileCard}>
        <Text style={styles.bankName}>{bank.name}</Text>
        <Text style={styles.cityText}>
          {bank.city}, {bank.state} ({bank.country})
        </Text>
        {!!bank.address && (
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={16} color={COLORS.textSecondary} />
            <Text style={styles.infoText}>{bank.address}</Text>
          </View>
        )}
        <View style={styles.infoRow}>
          <Ionicons name="call-outline" size={16} color={COLORS.textSecondary} />
          <Text style={styles.infoText}>{bank.phone}</Text>
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="mail-outline" size={16} color={COLORS.textSecondary} />
          <Text style={styles.infoText}>{bank.email}</Text>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.primaryAction} onPress={() => dialPhone(bank.phone)}>
            <Ionicons name="call" size={16} color="#FFF" />
            <Text style={styles.primaryActionText}>Call Bank</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryAction} onPress={() => sendEmail(bank.email, bank.name)}>
            <Ionicons name="mail" size={16} color={COLORS.primary} />
            <Text style={styles.secondaryActionText}>Email</Text>
          </TouchableOpacity>
        </View>
      </View>

      <DisclaimerBanner />

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Blood Group Inventory ({totalUnits} total units)</Text>
        <TouchableOpacity
          style={styles.manageLink}
          onPress={() => navigation.navigate('Manage Stock', { preselectBankId: bank.bank_id })}
        >
          <Ionicons name="create-outline" size={15} color={COLORS.primary} />
          <Text style={styles.manageLinkText}>Update Stock</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.grid}>
        {inventory.map((item) => {
          const badge = getStockBadge(item.available_units);
          const fresh = getFreshnessInfo(item.last_update_timestamp);
          return (
            <View key={item.blood_group} style={styles.stockCard}>
              <View style={styles.stockTop}>
                <BloodGroupBadge group={item.blood_group} size="sm" />
                <View style={[styles.statusChip, { backgroundColor: badge.bg }]}>
                  <Text style={[styles.statusText, { color: badge.color }]}>{badge.label}</Text>
                </View>
              </View>
              <Text style={styles.unitsBig}>{item.available_units} units</Text>
              <Text style={[styles.freshSmall, { color: fresh.color }]}>{fresh.label}</Text>
              <Text style={styles.timestampText}>{formatReadableDate(item.last_update_timestamp)}</Text>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  bankName: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  cityText: { fontSize: 13, fontWeight: '700', color: COLORS.primary, marginTop: 4, marginBottom: 10 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6, gap: 8 },
  infoText: { flex: 1, fontSize: 13, color: COLORS.textSecondary, lineHeight: 18 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 11,
    gap: 6,
  },
  primaryActionText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  secondaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primarySoft,
    borderRadius: 12,
    paddingVertical: 11,
    gap: 6,
  },
  secondaryActionText: { color: COLORS.primary, fontWeight: '700', fontSize: 14 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  manageLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  manageLinkText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  stockCard: {
    width: '48.5%',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  stockTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusChip: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
  statusText: { fontSize: 10, fontWeight: '700' },
  unitsBig: { fontSize: 20, fontWeight: '800', color: COLORS.text, marginTop: 10 },
  freshSmall: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  timestampText: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
});
