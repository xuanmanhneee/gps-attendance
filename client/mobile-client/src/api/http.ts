import { getToken } from '@/services/token';
import { createHttpClient } from '@gps-attendance/shared';
import { BASE_URL } from './api';
import { observeServerTime } from '../services/server-clock';

export const httpClient = createHttpClient(
  BASE_URL,
  () => getToken(),
  undefined,
  observeServerTime,
);
