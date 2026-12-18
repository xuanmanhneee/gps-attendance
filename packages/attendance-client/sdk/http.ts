export { createHttpClient } from '../../shared/src/api/create-http-client';
export { serverNow } from '../../shared/src/api/fetch-client';
export * from '../../shared/src/api/permissions';
export type {
  HttpClient,
  TokenProvider,
} from '../../shared/src/api/http-client';
export {
  ApiError,
  isRetryableApiError,
  CommonErrorCode,
  AttendanceSessionErrorCode,
  AttendanceReviewErrorCode,
  type ApiErrorCode,
  type ApiResponse,
} from '../../shared/src/api/response';
