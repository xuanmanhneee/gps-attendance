/**
 * Khung giờ tiết học mặc định dùng chung cho ca học và phiên điểm danh.
 *
 * Chỉ cố định mốc giờ (`HH:mm`); ngày học vẫn do người dùng chọn linh hoạt
 * theo lịch thực tế. Các input giờ vẫn chỉnh tay bình thường khi cần ngoại lệ.
 */

export type ClassSessionPart = 'morning' | 'afternoon' | 'evening';

export type ClassPeriod = {
  period: number;
  session: ClassSessionPart;
  startTime: string;
  endTime: string;
};

export type ClassPeriodBreak = {
  session: Exclude<ClassSessionPart, 'evening'>;
  startTime: string;
  endTime: string;
  label: string;
};

export type ClassPeriodRange = {
  startPeriod: number;
  endPeriod: number;
  startTime: string;
  endTime: string;
  label: string;
};

export type ClassShiftPreset = ClassPeriodRange & {
  id: string;
  session: ClassSessionPart;
  shortLabel: string;
};

export const CLASS_SESSION_LABELS: Record<ClassSessionPart, string> = {
  morning: 'Buổi sáng',
  afternoon: 'Buổi chiều',
  evening: 'Buổi tối',
};

export const CLASS_PERIODS: readonly ClassPeriod[] = [
  // Buổi sáng
  { period: 1, session: 'morning', startTime: '07:30', endTime: '08:20' },
  { period: 2, session: 'morning', startTime: '08:20', endTime: '09:10' },
  { period: 3, session: 'morning', startTime: '09:30', endTime: '10:20' },
  { period: 4, session: 'morning', startTime: '10:20', endTime: '11:10' },
  // Buổi chiều
  { period: 7, session: 'afternoon', startTime: '13:00', endTime: '13:50' },
  { period: 8, session: 'afternoon', startTime: '13:50', endTime: '14:40' },
  { period: 9, session: 'afternoon', startTime: '14:50', endTime: '15:40' },
  { period: 10, session: 'afternoon', startTime: '15:40', endTime: '16:30' },
  // Buổi tối
  { period: 11, session: 'evening', startTime: '16:40', endTime: '17:30' },
  { period: 12, session: 'evening', startTime: '17:30', endTime: '18:20' },
  { period: 13, session: 'evening', startTime: '18:20', endTime: '19:10' },
  { period: 14, session: 'evening', startTime: '19:10', endTime: '20:00' },
] as const;

export const CLASS_PERIOD_BREAKS: readonly ClassPeriodBreak[] = [
  {
    session: 'morning',
    startTime: '09:10',
    endTime: '09:30',
    label: 'Giải lao sáng: 09:10–09:30',
  },
  {
    session: 'afternoon',
    startTime: '14:40',
    endTime: '14:50',
    label: 'Giải lao chiều: 14:40–14:50',
  },
] as const;

export const DEFAULT_CLASS_PERIOD_START = '07:30';
export const DEFAULT_CLASS_PERIOD_END = '09:10';

export const formatClassPeriodLabel = (
  startPeriod: number,
  endPeriod: number,
): string =>
  startPeriod === endPeriod
    ? `Tiết ${startPeriod}`
    : `Tiết ${startPeriod}–${endPeriod}`;

export const getClassPeriod = (period: number): ClassPeriod | undefined =>
  CLASS_PERIODS.find((item) => item.period === period);

export const getClassPeriodRange = (
  startPeriod: number,
  endPeriod: number,
): ClassPeriodRange | null => {
  const start = getClassPeriod(startPeriod);
  const end = getClassPeriod(endPeriod);
  if (!start || !end || end.period < start.period) return null;

  return {
    startPeriod: start.period,
    endPeriod: end.period,
    startTime: start.startTime,
    endTime: end.endTime,
    label: formatClassPeriodLabel(start.period, end.period),
  };
};

export const CLASS_SHIFT_PRESETS: readonly ClassShiftPreset[] = [
  {
    id: 'morning-1-2',
    session: 'morning',
    startPeriod: 1,
    endPeriod: 2,
    startTime: '07:30',
    endTime: '09:10',
    label: 'Tiết 1–2',
    shortLabel: 'T1–2',
  },
  {
    id: 'morning-3-4',
    session: 'morning',
    startPeriod: 3,
    endPeriod: 4,
    startTime: '09:30',
    endTime: '11:10',
    label: 'Tiết 3–4',
    shortLabel: 'T3–4',
  },
  {
    id: 'morning-1-4',
    session: 'morning',
    startPeriod: 1,
    endPeriod: 4,
    startTime: '07:30',
    endTime: '11:10',
    label: 'Tiết 1–4',
    shortLabel: 'Cả sáng',
  },
  {
    id: 'afternoon-7-8',
    session: 'afternoon',
    startPeriod: 7,
    endPeriod: 8,
    startTime: '13:00',
    endTime: '14:40',
    label: 'Tiết 7–8',
    shortLabel: 'T7–8',
  },
  {
    id: 'afternoon-9-10',
    session: 'afternoon',
    startPeriod: 9,
    endPeriod: 10,
    startTime: '14:50',
    endTime: '16:30',
    label: 'Tiết 9–10',
    shortLabel: 'T9–10',
  },
  {
    id: 'afternoon-7-10',
    session: 'afternoon',
    startPeriod: 7,
    endPeriod: 10,
    startTime: '13:00',
    endTime: '16:30',
    label: 'Tiết 7–10',
    shortLabel: 'Cả chiều',
  },
  {
    id: 'evening-11-12',
    session: 'evening',
    startPeriod: 11,
    endPeriod: 12,
    startTime: '16:40',
    endTime: '18:20',
    label: 'Tiết 11–12',
    shortLabel: 'T11–12',
  },
  {
    id: 'evening-13-14',
    session: 'evening',
    startPeriod: 13,
    endPeriod: 14,
    startTime: '18:20',
    endTime: '20:00',
    label: 'Tiết 13–14',
    shortLabel: 'T13–14',
  },
  {
    id: 'evening-11-14',
    session: 'evening',
    startPeriod: 11,
    endPeriod: 14,
    startTime: '16:40',
    endTime: '20:00',
    label: 'Tiết 11–14',
    shortLabel: 'Cả tối',
  },
] as const;

export const findMatchingClassPeriodRange = (
  startTime: string,
  endTime: string,
): ClassPeriodRange | null => {
  const start = CLASS_PERIODS.find((item) => item.startTime === startTime);
  const end = CLASS_PERIODS.find((item) => item.endTime === endTime);
  if (!start || !end || end.period < start.period) return null;

  return getClassPeriodRange(start.period, end.period);
};
