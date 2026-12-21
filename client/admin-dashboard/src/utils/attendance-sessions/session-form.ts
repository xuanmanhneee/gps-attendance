/**
 * Logic thuần cho form tạo phiên điểm danh.
 *
 * Tách khỏi component để validate/parse có thể kiểm tra bằng `node:test` mà
 * không cần DOM, và để component chỉ hiển thị kết quả đã tính sẵn.
 */
import type {
  CreateAttendanceSessionRequest,
  BleVerificationMode,
  SessionStatus,
  UpdateAttendanceSessionRequest,
} from '@gps-attendance/shared';

import type { TranslationKey } from '../../i18n/translation-keys';

export type SessionFormValues = {
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openDate: string;
  openTime: string;
  closeDate: string;
  closeTime: string;

  unitInclude: number[];
  unitExclude: number[];
  tagInclude: number[];
  tagExclude: number[];
  codeIncludeText: string;
  codeExcludeText: string;
  cohortInclude: string[];
  cohortExclude: string[];
  bleVerificationMode: BleVerificationMode;
  bleRssiThreshold: number;
};

/** Field thật của form; mọi message đều gắn được vào một input cụ thể. */
export type SessionFormField =
  | 'title'
  | 'latitude'
  | 'longitude'
  | 'radius'
  | 'closeTime'
  | 'codeIncludeText';

export const SESSION_FORM_FIELDS: readonly SessionFormField[] = [
  'title',
  'latitude',
  'longitude',
  'radius',
  'closeTime',
  'codeIncludeText',
];

export type SessionFormErrors = Partial<
  Record<SessionFormField, TranslationKey>
>;

/** Định dạng `YYYY-MM-DDTHH:mm` theo giờ local (tránh lệch múi giờ UTC). */
export const toLocalDateTimeInput = (date: Date): string => {
  const pad = (value: number) => value.toString().padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/**
 * Giá trị mặc định cho mỗi lần mở modal: phiên mở ở thời điểm hiện tại và đóng
 * sau 2 giờ. Tính tại thời điểm mount nên không bị "cũ" như defaultValues giữ
 * trong state.
 */
export const createDefaultSessionFormValues = (
  now: Date = new Date(),
): SessionFormValues => {
  const closeAt = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const [openDate, openTime] = toLocalDateTimeInput(now).split('T');
  const [closeDate, closeTime] = toLocalDateTimeInput(closeAt).split('T');

  return {
    title: '',
    latitude: Number.NaN,
    longitude: Number.NaN,
    radius: 50,
    openDate: openDate ?? '',
    openTime: openTime ?? '',
    closeDate: closeDate ?? '',
    closeTime: closeTime ?? '',
    unitInclude: [],
    unitExclude: [],
    tagInclude: [],
    tagExclude: [],
    codeIncludeText: '',
    codeExcludeText: '',
    cohortInclude: [],
    cohortExclude: [],
    bleVerificationMode: 'OPTIONAL',
    bleRssiThreshold: -75,
  };
};

/** Parse chuỗi mã người tham gia phân cách bằng dấu phẩy: trim, bỏ rỗng, dedup. */
export const parseParticipantCodes = (raw: string): string[] => {
  const seen = new Set<string>();

  for (const part of raw.split(/[,;\s]+/)) {
    const code = part.trim();
    if (code) seen.add(code);
  }

  return Array.from(seen);
};

/** Ghép ngày + giờ local thành chuỗi gửi backend; rỗng khi thiếu một phần. */
export const combineLocalDateTime = (date: string, time: string): string =>
  date && time ? `${date}T${time}` : '';

/** `closeAt` phải sau `openAt`; so sánh trên timestamp local. */
export const isCloseAfterOpen = (openAt: string, closeAt: string): boolean => {
  const open = Date.parse(openAt);
  const close = Date.parse(closeAt);

  return Number.isFinite(open) && Number.isFinite(close) && close > open;
};

const validateRange = (
  value: number,
  min: number,
  max: number,
  requiredKey: TranslationKey,
  invalidKey: TranslationKey,
): TranslationKey | undefined => {
  if (!Number.isFinite(value)) return requiredKey;
  if (value < min || value > max) return invalidKey;

  return undefined;
};

/**
 * Validate toàn bộ form trước khi gửi.
 *
 * Trả về translation key theo từng field để UI hiển thị lỗi i18n; không throw,
 * không phụ thuộc DOM.
 */
export const validateSessionForm = (
  values: SessionFormValues,
): SessionFormErrors => {
  const errors: SessionFormErrors = {};

  if (values.title.trim().length === 0) {
    errors.title = 'sessions.form.titleRequired';
  }

  const latitudeError = validateRange(
    values.latitude,
    LATITUDE_MIN,
    LATITUDE_MAX,
    'sessions.form.latitudeRequired',
    'sessions.form.latitudeInvalid',
  );

  if (latitudeError) errors.latitude = latitudeError;

  const longitudeError = validateRange(
    values.longitude,
    LONGITUDE_MIN,
    LONGITUDE_MAX,
    'sessions.form.longitudeRequired',
    'sessions.form.longitudeInvalid',
  );

  if (longitudeError) errors.longitude = longitudeError;

  const radiusError = validateRange(
    values.radius,
    RADIUS_MIN,
    Number.MAX_SAFE_INTEGER,
    'sessions.form.radiusRequired',
    'sessions.form.radiusInvalid',
  );

  if (radiusError) errors.radius = radiusError;

  const openAt = combineLocalDateTime(values.openDate, values.openTime);
  const closeAt = combineLocalDateTime(values.closeDate, values.closeTime);

  if (!openAt) {
    errors.closeTime = 'sessions.form.openTimeRequired';
  } else if (!closeAt) {
    errors.closeTime = 'sessions.form.closeTimeRequired';
  } else if (!isCloseAfterOpen(openAt, closeAt)) {
    errors.closeTime = 'sessions.form.timeRangeInvalid';
  }

  if (
    parseParticipantCodes(values.codeIncludeText).length === 0 &&
    parseParticipantCodes(values.codeExcludeText).length === 0 &&
    values.unitInclude.length === 0 &&
    values.unitExclude.length === 0 &&
    values.tagInclude.length === 0 &&
    values.tagExclude.length === 0 &&
    values.cohortInclude.length === 0 &&
    values.cohortExclude.length === 0
  ) {
    errors.codeIncludeText = 'sessions.form.participantCodesRequired';
  }

  return errors;
};

/**
 * Dựng payload đúng `CreateAttendanceSessionRequest`.
 *
 * Chỉ gọi sau khi `validateSessionForm` không còn lỗi.
 */
export const buildCreateSessionRequest = (
  values: SessionFormValues,
): CreateAttendanceSessionRequest => {
  const includeCodes = parseParticipantCodes(values.codeIncludeText);
  const excludeCodes = parseParticipantCodes(values.codeExcludeText);
  const unitFilter =
    values.unitInclude.length > 0 || values.unitExclude.length > 0
      ? {
          include: values.unitInclude,
          exclude: values.unitExclude,
        }
      : undefined;
  const tagFilter =
    values.tagInclude.length > 0 || values.tagExclude.length > 0
      ? {
          include: values.tagInclude,
          exclude: values.tagExclude,
        }
      : undefined;
  const codeFilter =
    includeCodes.length > 0 || excludeCodes.length > 0
      ? {
          ...(includeCodes.length > 0 && { include: includeCodes }),
          ...(excludeCodes.length > 0 && { exclude: excludeCodes }),
        }
      : undefined;
  const cohortFilter =
    values.cohortInclude.length > 0 || values.cohortExclude.length > 0
      ? {
          include: values.cohortInclude,
          exclude: values.cohortExclude,
        }
      : undefined;

  let participantCriteria: CreateAttendanceSessionRequest['participantCriteria'] =
    undefined;
  if (cohortFilter) {
    participantCriteria = {
      cohortFilter,
      ...(unitFilter && { unitFilter }),
      ...(tagFilter && { tagFilter }),
      ...(codeFilter && { codeFilter }),
    };
  } else if (unitFilter) {
    participantCriteria = {
      unitFilter,
      ...(tagFilter && { tagFilter }),
      ...(codeFilter && { codeFilter }),
    };
  } else if (tagFilter) {
    participantCriteria = { tagFilter, ...(codeFilter && { codeFilter }) };
  } else if (codeFilter) {
    participantCriteria = { codeFilter };
  }

  return {
    title: values.title.trim(),
    latitude: values.latitude,
    longitude: values.longitude,
    radius: values.radius,
    openAt: combineLocalDateTime(values.openDate, values.openTime),
    closeAt: combineLocalDateTime(values.closeDate, values.closeTime),
    bleVerificationMode: values.bleVerificationMode,
    bleRssiThreshold: values.bleRssiThreshold,
    ...(participantCriteria && { participantCriteria }),
  };
};

export type SessionEditDirtyFields = Partial<
  Record<
    | 'title'
    | 'latitude'
    | 'longitude'
    | 'radius'
    | 'openDate'
    | 'openTime'
    | 'closeDate'
    | 'closeTime',
    boolean
  >
>;

/**
 * Chỉ dựng các field người dùng đã sửa và backend cho phép theo trạng thái.
 * Phiên đang mở tuyệt đối không gửi lại field đã khóa, kể cả form còn giữ giá
 * trị của chúng để hiển thị.
 */
export const buildUpdateSessionRequest = (
  values: SessionFormValues,
  dirtyFields: SessionEditDirtyFields,
  status: SessionStatus,
): UpdateAttendanceSessionRequest => {
  const request: UpdateAttendanceSessionRequest = {};
  const openAt = combineLocalDateTime(values.openDate, values.openTime);
  const closeAt = combineLocalDateTime(values.closeDate, values.closeTime);

  if (status === 'open') {
    if (dirtyFields.closeDate || dirtyFields.closeTime) {
      request.closeAt = closeAt;
    }
    return request;
  }

  if (dirtyFields.title) request.title = values.title.trim();
  if (dirtyFields.latitude) request.latitude = values.latitude;
  if (dirtyFields.longitude) request.longitude = values.longitude;
  if (dirtyFields.radius) request.radius = values.radius;
  if (dirtyFields.openDate || dirtyFields.openTime) request.openAt = openAt;
  if (dirtyFields.closeDate || dirtyFields.closeTime) request.closeAt = closeAt;

  return request;
};

/** Giới hạn trùng DTO backend (`@IsLatitude`, `@IsLongitude`, `@IsPositive`). */
export const LATITUDE_MIN = -90;
export const LATITUDE_MAX = 90;
export const LONGITUDE_MIN = -180;
export const LONGITUDE_MAX = 180;
export const RADIUS_MIN = 1;

/** Bước nhảy bán kính hiển thị trên UI — bội số của 10 m. */
export const RADIUS_STEP = 10;

/**
 * Snap bán kính về bội số gần nhất của `RADIUS_STEP`, tối thiểu `RADIUS_STEP`.
 *
 * Dùng cho UI (kéo trên bản đồ, blur khỏi input) để giá trị hiển thị luôn
 * đẹp. Không dùng trong `validateSessionForm` — validation vẫn cho phép giá
 * trị nhỏ hơn nếu người dùng sửa phiên cũ.
 */
export const snapRadius = (value: number): number => {
  if (!Number.isFinite(value)) return RADIUS_STEP;
  return Math.max(RADIUS_STEP, Math.round(value / RADIUS_STEP) * RADIUS_STEP);
};

export const resolveGeolocationErrorKey = (
  error: GeolocationPositionError,
): TranslationKey => {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'sessions.form.geolocationPermissionDenied';
    case error.POSITION_UNAVAILABLE:
      return 'sessions.form.geolocationUnavailable';
    case error.TIMEOUT:
      return 'sessions.form.geolocationTimeout';
    default:
      return 'sessions.form.geolocationUnavailable';
  }
};
