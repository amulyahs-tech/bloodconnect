import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';

export default function DisclaimerBanner({ compact = false }) {
  return (
    <View style={[styles.container, compact && styles.compact]}>
      <Ionicons name="information-circle" size={18} color={COLORS.warning} style={styles.icon} />
      <Text style={styles.text}>
        Displays recorded inventory only. Contact the blood bank directly to confirm physical availability before making arrangements.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.warningBg,
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginVertical: 8,
  },
  compact: {
    padding: 10,
    marginVertical: 6,
  },
  icon: {
    marginRight: 8,
    marginTop: 1,
  },
  text: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: '#92400E',
    fontWeight: '500',
  },
});
