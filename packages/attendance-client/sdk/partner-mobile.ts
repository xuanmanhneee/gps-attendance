import {
  createAttendanceClient,
  type AttendanceHttpClient,
  type AttendancePlatformAdapters,
} from '../src/index';
import type { PermissionProfile } from './http';

// HTTP của app chủ cung cấp phiên đăng nhập. Backend chủ dựng lại danh tính và quyền.
export function createPartnerMobileClient(
  host: AttendanceHttpClient,
  platform: AttendancePlatformAdapters,
) {
  const path = (url: string) =>
    '/v2/integration/mobile' + url.slice('/v2'.length);
  const client = createAttendanceClient(
    {
      get: <T>(url: string) => host.get<T>(path(url)),
      post: <T>(url: string, body?: unknown) => host.post<T>(path(url), body),
    },
    platform,
  );
  return {
    ...client,
    profile: () => host.get<PermissionProfile>(path('/v2/users/me')),
  };
}
