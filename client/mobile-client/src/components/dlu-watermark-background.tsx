import React, { type ReactNode } from 'react';
import {
  ImageBackground,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

interface DluWatermarkBackgroundProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function DluWatermarkBackground({
  children,
  style,
}: DluWatermarkBackgroundProps) {
  return (
    <ImageBackground
      source={require('../../assets/images/dlu-system-foreground.png')}
      resizeMode="contain"
      imageStyle={styles.watermark}
      style={[styles.background, style]}
    >
      {children}
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1, backgroundColor: '#F6FAF7' },
  watermark: { opacity: 0.06 },
});
