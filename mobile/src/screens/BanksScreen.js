import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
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
import { fetchBloodBanks, getBloodBanksInstant, getLastSourceMode } from '../services/api';
import { dialPhone, getFreshnessInfo } from '../utils/formatters';

export default function BanksScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [banks, setBanks] = useState(() => getBloodBanksInstant());
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasLiveDataRef = useRef(false);

  const loadBanks = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);

    try {
      if (!hasLiveDataRef.current) {
        setBanks(getBloodBanksInstant({ q: query }));
      }
      const data = await fetchBloodBanks({ q: query });
      hasLiveDataRef.current = getLastSourceMode() === 'live';
      setBanks(data.bloodBanks || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [query]);

  useFocusEffect(
    useCallback(() => {
      loadBanks(false);
    }, [loadBanks])
  );

  useEffect(() => {
    const timer = setInterval(() => {
      loadBanks(false);
    }, 30 * 60 * 1000);
    return () => clearInterval(timer);
  }, [loadBanks]);

  const renderBank = ({ item }) => {
    const freshness = getFreshnessInfo(item.latest_update);
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('BankDetail', { bankId: item.bank_id, bankName: item.name })}
      >
        <View style={styles.row}>
          <View style={styles.iconCircle}>
            <Ionicons name="business" size={20} color={COLORS.primary} />
          </View>
          <View style={styles.info}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.location}>{item.city}, {item.state}</Text>
            {!!item.address && (
              <Text style={styles.address} numberOfLines={1}>{item.address}</Text>
            )}
          </View>
          <View style={styles.unitsBadge}>
            <Text style={styles.unitsNum}>{item.total_units}</Text>
            <Text style={styles.unitsSub}>total</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <View style={[styles.freshPill, { backgroundColor: freshness.bg, borderColor: freshness.border }]}>
            <Text style={[styles.freshText, { color: freshness.color }]}>{freshness.label}</Text>
          </View>
          <View style={styles.actions}>
            <TouchableOpacity style={styles.smallBtn} onPress={() => dialPhone(item.phone)}>
              <Ionicons name="call-outline" size={14} color={COLORS.primary} />
              <Text style={styles.smallBtnText}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.smallBtn, styles.primarySmallBtn]}
              onPress={() => navigation.navigate('BankDetail', { bankId: item.bank_id, bankName: item.name })}
            >
              <Text style={styles.primarySmallText}>Inventory</Text>
              <Ionicons name="arrow-forward" size={14} color="#FFF" />
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
        <Text style={styles.title}>Blood Bank Directory</Text>
        <Text style={styles.subtitle}>{banks.length} verified centers across India</Text>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} />
          <TextInput
            style={styles.input}
            placeholder="Search bank name, city, or street..."
            placeholderTextColor={COLORS.textMuted}
            value={query}
            onChangeText={setQuery}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          data={banks}
          keyExtractor={(item) => String(item.bank_id)}
          renderItem={renderBank}
          initialNumToRender={12}
          maxToRenderPerBatch={15}
          windowSize={7}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadBanks(true)} colors={[COLORS.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyText}>No blood banks matched "{query}"</Text>
            </View>
          }
        />
      )}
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
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 12, color: COLORS.textMuted, marginTop: 2, marginBottom: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  input: { flex: 1, minWidth: 0, marginLeft: 8, fontSize: 14, color: COLORS.text },
  list: { padding: 14, paddingBottom: 24 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 13,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, minWidth: 0, marginHorizontal: 10 },
  name: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  location: { fontSize: 12, color: COLORS.primary, fontWeight: '600', marginTop: 2 },
  address: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  unitsBadge: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  unitsNum: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  unitsSub: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600' },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  freshPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  freshText: { fontSize: 11, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
    gap: 4,
  },
  smallBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  primarySmallBtn: { backgroundColor: COLORS.primary },
  primarySmallText: { fontSize: 12, fontWeight: '700', color: '#FFF' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { color: COLORS.textMuted, fontSize: 14 },
});
