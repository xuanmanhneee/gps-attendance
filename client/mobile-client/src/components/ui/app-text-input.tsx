import React, { forwardRef } from 'react';
import { TextInput as NativeTextInput, type TextInputProps } from 'react-native';

import { normalizeTypographyStyle } from '@/components/ui/app-text';

export const AppTextInput = forwardRef<NativeTextInput, TextInputProps>(
  function AppTextInput({ style, ...props }, ref) {
    return <NativeTextInput ref={ref} {...props} style={normalizeTypographyStyle(style)} />;
  },
);

export { AppTextInput as TextInput };
