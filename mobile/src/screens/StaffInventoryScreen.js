import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SHADOWS } from '../constants/theme';
import { fetchBankDetail, fetchBloodBanks, getLastSourceMode, updateBankInventory } from '../services/api';
import { formatReadableDate, getFreshnessInfo } from '../utils/formatters';
import BloodGroupBadge from '../components/BloodGroupBadge';

export default function StaffInventoryScreen({ route }) {
  const insets = useSafeAreaInsets();
  const preselectBankId = route?.params?.preselectBankId;
  const [banks, setBanks] = useState([]);
  const [selectedBankId, setSelectedBankId] = useState(preselectBankId || 1);
  const [bankDetail, setBankDetail] = useState(null);
  const [draftUnits, setDraftUnits] = useState({});
  const [savingGroup, setSavingGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [bankFilter, setBankFilter] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  useEffect(() => {
    if (preselectBankId) {
      setSelectedBankId(preselectBankId);
    }
  }, [preselectBankId]);

  useEffect(() => {
    fetchBloodBanks()
      .then((res) => setBanks(res.bloodBanks || []))
      .catch(() => {});
  }, []);

  const loadBankInventory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchBankDetail(selectedBankId);
      setBankDetail(res);
      const map = {};
      for (const item of res.inventory || []) {
        map[item.blood_group] = String(item.available_units);
      }
      setDraftUnits(map);
    } finally {
      setLoading(false);
    }
  }, [selectedBankId]);

  useFocusEffect(
    useCallback(() => {
      loadBankInventory();
    }, [loadBankInventory])
  );

  const adjustUnit = (group, delta) => {
    setDraftUnits((prev) => {
      const cur = Math.max(0, parseInt(prev[group] || '0', 10) || 0);
      return { ...prev, [group]: String(Math.max(0, cur + delta)) };
    });
  };

  const handleSaveGroup = async (group) => {
    const parsed = parseInt(draftUnits[group] || '0', 10);
    if (Number.isNaN(parsed) || parsed < 0) {
      Alert.alert('Invalid Units', 'Please enter a valid non-negative integer.');
      return;
    }

    setSavingGroup(group);
    setBannerMsg('');
    try {
      await updateBankInventory({
        bankId: selectedBankId,
        bloodGroup: group,
        availableUnits: parsed,
      });
      await loadBankInventory();
      const modeLabel = getLastSourceMode() === 'live' ? 'Synced to Live Backend' : 'Saved Locally';
      setBannerMsg(`Updated ${group} to ${parsed} units (${modeLabel}).`);
    } catch (err) {
      Alert.alert('Update Failed', err.message || 'Could not update stock.');
    } finally {
      setSavingGroup(null);
    }
  };

  const filteredBanks = banks.filter((b) => {
    if (!bankFilter.trim()) return true;
    const q = bankFilter.trim().toLowerCase();
    return b.name.toLowerCase().includes(q) || b.city.toLowerCase().includes(q);
  });

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
        <View style={styles.titleRow}>
          <View>
            <Text style={styles.title}>Manage Blood Stock</Text>
            <Text style={styles.subtitle}>Zero-Login Staff Portal — Select any bank to update</Text>
          </View>
          <View style={styles.noAuthPill}>
            <Ionicons name="lock-open-outline" size={14} color={COLORS.success} />
            <Text style={styles.noAuthText}>No Login</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.selectorBtn} onPress={() => setPickerVisible(true)}>
          <View style={styles.selectorInfo}>
            <Text style={styles.selectorLabel}>ACTIVE BLOOD BANK</Text>
            <Text style={styles.selectorName} numberOfLines={1}>
              {bankDetail?.bank?.name || 'Select a blood bank...'}
            </Text>
            {bankDetail?.bank && (
              <Text style={styles.selectorCity}>{bankDetail.bank.city}, {bankDetail.bank.state}</Text>
            )}
          </View>
          <Ionicons name="swap-horizontal" size={20} color={COLORS.primary} />
        </TouchableOpacity>
      </View>

      {!!bannerMsg && (
        <View style={styles.successBanner}>
          <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
          <Text style={styles.successBannerText}>{bannerMsg}</Text>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {(bankDetail?.inventory || []).map((item) => {
            const fresh = getFreshnessInfo(item.last_update_timestamp);
            const isSaving = savingGroup === item.blood_group;
            return (
              <View key={item.blood_group} style={styles.rowCard}>
                <View style={styles.rowLeft}>
                  <BloodGroupBadge group={item.blood_group} />
                  <View style={styles.rowMeta}>
                    <Text style={styles.currentLabel}>Current: {item.available_units} units</Text>
                    <Text style={[styles.freshLabel, { color: fresh.color }]}>{fresh.label}</Text>
                    <Text style={styles.timeLabel}>{formatReadableDate(item.last_update_timestamp)}</Text>
                  </View>
                </View>

                <View style={styles.controls}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustUnit(item.blood_group, -1)}
                  >
                    <Ionicons name="remove" size={18} color={COLORS.text} />
                  </TouchableOpacity>

                  <TextInput
                    style={styles.unitInput}
                    keyboardType="number-pad"
                    value={draftUnits[item.blood_group] ?? '0'}
                    onChangeText={(txt) =>
                      setDraftUnits((prev) => ({
                        ...prev,
                        [item.blood_group]: txt.replace(/[^0-9]/g, ''),
                      }))
                    }
                  />

                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustUnit(item.blood_group, 1)}
                  >
                    <Ionicons name="add" size={18} color={COLORS.text} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
                    disabled={isSaving}
                    onPress={() => handleSaveGroup(item.blood_group)}
                  >
                    {isSaving ? (
                      <ActivityIndicator size="small" color="#FFF" />
                    ) : (
                      <Text style={styles.saveBtnText}>Save</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <Modal visible={pickerVisible} animationType="slide" onRequestClose={() => setPickerVisible(false)}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Blood Bank</Text>
            <TouchableOpacity onPress={() => setPickerVisible(false)}>
              <Ionicons name="close" size={26} color={COLORS.text} />
            </TouchableOpacity>
          </View>
          <View style={styles.modalSearchBox}>
            <Ionicons name="search" size={18} color={COLORS.textMuted} />
            <TextInput
              style={styles.modalSearchInput}
              placeholder="Search by bank name or city..."
              placeholderTextColor={COLORS.textMuted}
              value={bankFilter}
              onChangeText={setBankFilter}
            />
          </View>
          <FlatList
            data={filteredBanks}
            keyExtractor={(b) => String(b.bank_id)}
            renderItem={({ item }) => {
              const selected = item.bank_id === selectedBankId;
              return (
                <TouchableOpacity
                  style={[styles.pickerRow, selected && styles.pickerRowActive]}
                  onPress={() => {
                    setSelectedBankId(item.bank_id);
                    setPickerVisible(false);
                    setBannerMsg('');
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickerName}>{item.name}</Text>
                    <Text style={styles.pickerCity}>{item.city}, {item.state}</Text>
                  </View>
                  {selected && <Ionicons name="checkmark-circle" size={22} color={COLORS.primary} />}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
  header: {
    backgroundColor: COLORS.surface,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  noAuthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.successBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    gap: 4,
  },
  noAuthText: { fontSize: 11, fontWeight: '700', color: COLORS.success },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
  },
  selectorInfo: { flex: 1, marginRight: 10 },
  selectorLabel: { fontSize: 10, fontWeight: '800', color: COLORS.primary, letterSpacing: 0.6 },
  selectorName: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  selectorCity: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.successBg,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#A7F3D0',
    gap: 8,
  },
  successBannerText: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.success },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 16, paddingBottom: 32 },
  rowCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  rowMeta: { flex: 1, marginLeft: 12 },
  currentLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  freshLabel: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  timeLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  unitInput: {
    width: 58,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.text,
  },
  saveBtn: {
    flex: 1,
    minWidth: 72,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  modalContainer: { flex: 1, backgroundColor: COLORS.background, paddingTop: 48 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  modalSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: 16,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalSearchInput: { flex: 1, marginLeft: 8, fontSize: 14, color: COLORS.text },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  pickerRowActive: { backgroundColor: COLORS.primarySoft },
  pickerName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  pickerCity: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
});
