import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../constants/theme';

export default function BloodGroupBadge({ group, size = 'md' }) {
  const isSmall = size === 'sm';
  const isLarge = size === 'lg';
  return (
    <View
      style={[
        styles.badge,
        isSmall && styles.badgeSm,
        isLarge && styles.badgeLg,
      ]}
    >
      <Text
        style={[
          styles.text,
          isSmall && styles.textSm,
          isLarge && styles.textLg,
        ]}
      >
        {group}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primaryLight,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeSm: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 40,
    borderRadius: 8,
  },
  badgeLg: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 58,
    borderRadius: 12,
  },
  text: {
    color: COLORS.primary,
    fontWeight: '800',
    fontSize: 15,
  },
  textSm: {
    fontSize: 13,
  },
  textLg: {
    fontSize: 18,
  },
});
