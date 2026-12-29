export type MobileRuntimeKind = 'web' | 'expo-go' | 'native';

export interface PlatformCapability {
  supported: boolean;
  label: string;
  reason: string;
}

export interface PlatformCapabilities {
  runtime: MobileRuntimeKind;
  runtimeLabel: string;
  hasBleNativeModule: boolean;
  gpsCheckIn: PlatformCapability;
  qrCheckIn: PlatformCapability;
  bleScan: PlatformCapability;
  bleBroadcast: PlatformCapability;
  deviceAttestation: PlatformCapability;
}

export function buildPlatformCapabilities(
  runtime: MobileRuntimeKind,
  hasBleNativeModule: boolean,
): PlatformCapabilities {
  const bleAvailable = runtime === 'native' && hasBleNativeModule;

  if (runtime === 'web') {
    return {
      runtime,
      runtimeLabel: 'Trình duyệt Web',
      hasBleNativeModule: false,
      gpsCheckIn: {
        supported: true,
        label: 'Hỗ trợ',
        reason: 'Trình duyệt hỗ trợ lấy GPS cơ bản (độ chính xác phụ thuộc thiết bị).',
      },
      qrCheckIn: {
        supported: true,
        label: 'Hỗ trợ',
        reason: 'Có thể nhập/quét QR động khi trình duyệt được cấp quyền camera.',
      },
      bleScan: {
        supported: false,
        label: 'Không hỗ trợ trên Web',
        reason: 'Quét Bluetooth Low Energy cần ứng dụng native Android/iOS.',
      },
      bleBroadcast: {
        supported: false,
        label: 'Không hỗ trợ trên Web',
        reason: 'Phát beacon BLE cần ứng dụng native Android/iOS.',
      },
      deviceAttestation: {
        supported: false,
        label: 'Không hỗ trợ trên Web',
        reason: 'Play Integrity / App Attest chỉ hoạt động trên bản build native.',
      },
    };
  }

  if (runtime === 'expo-go') {
    return {
      runtime,
      runtimeLabel: 'Expo Go (thử nghiệm)',
      hasBleNativeModule: false,
      gpsCheckIn: {
        supported: true,
        label: 'Hỗ trợ',
        reason: 'Điểm danh GPS hoạt động bình thường trên Expo Go.',
      },
      qrCheckIn: {
        supported: true,
        label: 'Hỗ trợ',
        reason: 'Quét mã QR động hoạt động bình thường trên Expo Go.',
      },
      bleScan: {
        supported: false,
        label: 'Cần Native Build',
        reason: 'Expo Go không chứa native BLE module; hãy cài bản Android/iOS native hoặc dùng QR.',
      },
      bleBroadcast: {
        supported: false,
        label: 'Cần Native Build',
        reason: 'Expo Go không hỗ trợ phát beacon BLE; hãy cài bản Android/iOS native.',
      },
      deviceAttestation: {
        supported: false,
        label: 'Chế độ thử nghiệm',
        reason: 'Play Integrity / App Attest cần bản phát hành native để xác thực thật.',
      },
    };
  }

  return {
    runtime,
    runtimeLabel: 'Ứng dụng Native',
    hasBleNativeModule: bleAvailable,
    gpsCheckIn: {
      supported: true,
      label: 'Hỗ trợ đầy đủ',
      reason: 'Hỗ trợ GPS độ chính xác cao và phát hiện vị trí giả mạo.',
    },
    qrCheckIn: {
      supported: true,
      label: 'Hỗ trợ đầy đủ',
      reason: 'Hỗ trợ quét QR động trong lớp.',
    },
    bleScan: bleAvailable
      ? {
          supported: true,
          label: 'Sẵn sàng (cần hiệu chuẩn)',
          reason: 'Đã tích hợp BLE module; khuyến nghị giữ ở OPTIONAL cho tới khi đo RSSI thực địa.',
        }
      : {
          supported: false,
          label: 'Thiếu BLE module',
          reason: 'Bản build native hiện tại chưa chứa BLE module. Hãy dùng QR hoặc cài bản mới hơn.',
        },
    bleBroadcast: bleAvailable
      ? {
          supported: true,
          label: 'Sẵn sàng',
          reason: 'Có thể phát beacon xoay vòng 30 giây khi giữ màn hình ở foreground.',
        }
      : {
          supported: false,
          label: 'Thiếu BLE module',
          reason: 'Bản build native hiện tại chưa chứa BLE module.',
        },
    deviceAttestation: {
      supported: true,
      label: 'Hỗ trợ',
      reason: 'Sử dụng Play Integrity (Android) hoặc App Attest (iOS) theo cấu hình máy chủ.',
    },
  };
}
