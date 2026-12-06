/**
 * "Made in JKUAT / Industrial Park" (owner, 5 Dec 2026: "just below the word Tukua so it's conspicuous"): the
 * JKUAT crest and the JKUAT Industrial Park logo side by side in a small pill, as the web's MadeInJkuat. Flat
 * colours only. `on="dark"` for dark backgrounds; the logos sit on white discs so they read on either.
 */
import React from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Colors } from '../../theme/yana';
import { useAuthScale } from './useAuthScale';

const JKUAT_CREST = require('../../../assets/images/brand/jkuat-crest.png');
const JKUAT_INDUSTRIAL_PARK = require('../../../assets/images/brand/jkuat-industrial-park.png');

export function MadeInJkuat({ on = 'light', style }: { on?: 'light' | 'dark'; style?: StyleProp<ViewStyle> }) {
  const { s, font } = useAuthScale();
  const dark = on === 'dark';
  const disc = s(34);
  return (
    <View
      style={[
        styles.pill,
        {
          gap: s(8),
          paddingVertical: s(3),
          paddingLeft: s(3),
          paddingRight: s(14),
          borderRadius: disc,
          backgroundColor: dark ? 'rgba(255,255,255,0.10)' : Colors.white,
          borderColor: dark ? 'rgba(255,255,255,0.18)' : Colors.border,
        },
        style,
      ]}
      accessible
      accessibilityLabel="Made in JKUAT Industrial Park">
      <View style={styles.logos}>
        <View style={[styles.disc, { width: disc, height: disc, borderRadius: disc / 2, zIndex: 1 }]}>
          <Image source={JKUAT_CREST} style={{ width: disc - s(6), height: disc - s(6) }} resizeMode="contain" />
        </View>
        <View style={[styles.disc, { width: disc, height: disc, borderRadius: disc / 2, marginLeft: -s(6) }]}>
          <Image source={JKUAT_INDUSTRIAL_PARK} style={{ width: disc - s(8), height: disc - s(8) }} resizeMode="contain" />
        </View>
      </View>
      <View>
        <Text style={[styles.line, { fontSize: font(12), color: dark ? 'rgba(255,255,255,0.85)' : Colors.mutedForeground }]}>
          Made in <Text style={[styles.strong, { color: dark ? Colors.white : '#15411D' }]}>JKUAT</Text>
        </Text>
        <Text style={[styles.line, { fontSize: font(10.5), color: dark ? 'rgba(255,255,255,0.75)' : Colors.mutedForeground }]}>
          Industrial Park
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', borderWidth: 1 },
  logos: { flexDirection: 'row', alignItems: 'center' },
  disc: {
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
  },
  line: { fontFamily: 'Inter_400Regular' },
  strong: { fontFamily: 'Inter_700Bold', letterSpacing: 0.4 },
});
