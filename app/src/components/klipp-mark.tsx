import { Image, StyleSheet, View, type ViewStyle, type StyleProp } from 'react-native';

type KlippMarkProps = {
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/** Official Klipp brand asset. Keep all app surfaces aligned to this single source. */
export function KlippMark({ size = 40, style, accessibilityLabel = 'Klipp' }: KlippMarkProps) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[styles.frame, { width: size, height: size }, style]}>
      <Image
        accessible={false}
        source={require('../../assets/images/klipp-icon.png')}
        resizeMode="contain"
        style={styles.image}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
