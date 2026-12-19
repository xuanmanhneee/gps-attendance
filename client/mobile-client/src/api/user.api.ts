import { httpClient } from './http';
import type { UserProfileResponse } from '@gps-attendance/shared';

export const userApi = {
  updateProfile(fullname: string) {
    return httpClient.patch<UserProfileResponse>('/v2/users/me', { fullname });
  },
  getProfile(): Promise<UserProfileResponse> {
    return httpClient.get<UserProfileResponse>('/v2/users/me');
  },
};
