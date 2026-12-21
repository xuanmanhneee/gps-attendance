import { TextInput as NativeTextInput, type TextInputProps } from 'react-native';

import { normalizeTypographyStyle } from '@/components/ui/app-text';

export function AppTextInput({ style, ...props }: TextInputProps) {
  return <NativeTextInput {...props} style={normalizeTypographyStyle(style)} />;
}

export { AppTextInput as TextInput };
