import {
  StyleSheet,
  Text as NativeText,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from 'react-native';

import { Fonts, Typography } from '@/constants/theme';

export function normalizeTypographyStyle(style: StyleProp<TextStyle>): TextStyle {
  const flattenedStyle = StyleSheet.flatten(style) ?? {};
  const rawFontWeight = flattenedStyle.fontWeight;
  const fontWeight =
    (typeof rawFontWeight === 'number' && rawFontWeight > 700) ||
    (typeof rawFontWeight === 'string' &&
      /^\d+$/.test(rawFontWeight) &&
      Number(rawFontWeight) > 700)
      ? typeof rawFontWeight === 'number'
        ? 700
        : '700'
      : rawFontWeight;

  const fontVariant: TextStyle['fontVariant'] = flattenedStyle.fontVariant?.includes('tabular-nums')
    ? flattenedStyle.fontVariant
    : [...(flattenedStyle.fontVariant ?? []), 'tabular-nums'];

  return {
    ...flattenedStyle,
    fontFamily: flattenedStyle.fontFamily ?? Fonts.sans,
    fontSize: Math.max(flattenedStyle.fontSize ?? Typography.fontSizes.base, Typography.fontSizes.xs),
    fontWeight,
    fontVariant,
    letterSpacing:
      flattenedStyle.textTransform === 'uppercase' && (flattenedStyle.letterSpacing ?? 0) < 0.5
        ? 0.5
        : flattenedStyle.letterSpacing,
  };
}

export function AppText({ style, ...props }: TextProps) {
  return <NativeText {...props} style={normalizeTypographyStyle(style)} />;
}

export { AppText as Text };
