import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { BleAttendanceNative } from '../../modules/ble-attendance/src';
import {
  buildPlatformCapabilities,
  type MobileRuntimeKind,
  type PlatformCapabilities,
  type PlatformCapability,
} from './platform-capability-matrix';

export {
  buildPlatformCapabilities,
  type MobileRuntimeKind,
  type PlatformCapabilities,
  type PlatformCapability,
};

export function detectMobileRuntime(): MobileRuntimeKind {
  if (Platform.OS === 'web') return 'web';
  if (
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === 'expo'
  ) {
    return 'expo-go';
  }
  return 'native';
}

/**
 * Ma trận khả dụng tính năng theo môi trường chạy (Web / Expo Go / Native Build).
 * UI đọc trực tiếp từ đây để khóa/giải thích lý do trước khi người dùng bấm thao tác.
 */
export function getCurrentPlatformCapabilities(): PlatformCapabilities {
  const runtime = detectMobileRuntime();
  return buildPlatformCapabilities(runtime, BleAttendanceNative !== null);
}
