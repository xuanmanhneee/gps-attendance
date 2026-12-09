import { httpClient } from './http';
import type {
  ConfirmMyEmailChangeRequest,
  MyEmailChangeStatusResponse,
  RequestMyEmailChangeRequest,
  UpdateMyProfileRequest,
  UserProfileResponse,
} from '@gps-attendance/shared';

export const userApi = {
  getProfile(): Promise<UserProfileResponse> {
    return httpClient.get<UserProfileResponse>('/v0/users/me');
  },

  updateProfile(data: UpdateMyProfileRequest): Promise<UserProfileResponse> {
    return httpClient.patch<UserProfileResponse>('/v0/users/me', data);
  },

  requestEmailChange(data: RequestMyEmailChangeRequest): Promise<{ message: string }> {
    return httpClient.post<{ message: string }>(
      '/v0/users/me/email-change/request',
      data,
    );
  },

  getEmailChangeStatus(): Promise<MyEmailChangeStatusResponse> {
    return httpClient.get<MyEmailChangeStatusResponse>(
      '/v0/users/me/email-change/status',
    );
  },

  confirmEmailChange(data: ConfirmMyEmailChangeRequest): Promise<UserProfileResponse> {
    return httpClient.post<UserProfileResponse>(
      '/v0/users/me/email-change/confirm',
      data,
    );
  },
};