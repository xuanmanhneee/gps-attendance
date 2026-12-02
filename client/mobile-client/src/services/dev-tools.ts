declare const __DEV__: boolean;

export function isDevToolsEnabled(): boolean {
  return (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    process.env.EXPO_PUBLIC_ENABLE_DEV_TOOLS === 'true'
  );
}
