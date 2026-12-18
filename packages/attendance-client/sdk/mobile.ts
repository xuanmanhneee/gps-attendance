import { requireNativeModule } from 'expo';

export * from './core';

export function getAttendanceKey() {
  return requireNativeModule<{
    publicKey(): Promise<string>;
    sign(message: string): Promise<string>;
  }>('AttendanceKey');
}
