/**
 * The major yellow button (owner, 6 Dec 2026: "major yellow buttons should look like the bursary 'Give with M-Pesa'
 * button"). Brand yellow (the theme's secondary) with the dark green label and icon, weight 800 at 15, icon 17, a 14
 * corner radius and at least 48 high. Flat colour, no border, no gradient.
 *
 * Use it only for the one major action on a page (Give with M-Pesa, Record case, Send, Save register …), never for
 * small or secondary buttons. MoneyButton (variant "accent") and PrimaryButton (tone "accent") render through it.
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/AppThemeContext';

export function BrandButton({
  label,
  icon,
  onPress,
  disabled,
  busy,
  busyLabel,
  style,
  accessibilityLabel,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Shown instead of the label while busy (defaults to the label). */
  busyLabel?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { palette } = useAppTheme();
  const off = !!(disabled || busy);
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy: !!busy }}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: palette.secondary, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}>
      {busy ? (
        <ActivityIndicator size="small" color={palette.primary} />
      ) : icon ? (
        <Ionicons name={icon} size={17} color={palette.primary} />
      ) : null}
      <Text style={[styles.text, { color: palette.primary }]} numberOfLines={1}>
        {busy ? busyLabel ?? label : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 14,
    minHeight: 48,
  },
  text: { fontWeight: '800', fontSize: 15 },
});
