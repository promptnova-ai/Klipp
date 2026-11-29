import { StyleSheet, View, type ViewStyle, type StyleProp } from 'react-native';

import { KlippColors } from '@/lib/brand';

type KlippMarkProps = {
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/** The standalone Klipp K symbol. Reuse this component anywhere the brand appears. */
export function KlippMark({ size = 40, style, accessibilityLabel = 'Klipp' }: KlippMarkProps) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[styles.frame, { width: size, height: size, borderRadius: size * 0.28 }, style]}>
      <View style={[styles.stem, {
        left: size * 0.27, top: size * 0.22, width: size * 0.16, height: size * 0.56,
        borderRadius: size * 0.09,
      }]} />
      <View style={[styles.upper, {
        left: size * 0.43, top: size * 0.22, width: size * 0.16, height: size * 0.48,
        borderRadius: size * 0.09,
        transform: [{ rotate: '43deg' }],
      }]} />
      <View style={[styles.lower, {
        left: size * 0.43, top: size * 0.43, width: size * 0.16, height: size * 0.48,
        borderRadius: size * 0.09,
        transform: [{ rotate: '-43deg' }],
      }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    position: 'relative',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: KlippColors.white,
  },
  stem: { position: 'absolute', backgroundColor: KlippColors.blue },
  upper: { position: 'absolute', backgroundColor: KlippColors.teal },
  lower: { position: 'absolute', backgroundColor: KlippColors.blue },
});
