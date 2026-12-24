export const CAMPUS_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export type SemesterInfo = {
  key: string;
  semester: number;
  startYear: number;
  endYear: number;
  label: string;
  shortLabel: string;
  sort: number;
};

function parseVietnamYearMonth(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAMPUS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = Number(parts.find((item) => item.type === 'year')?.value);
  const month = Number(parts.find((item) => item.type === 'month')?.value);

  if (Number.isFinite(year) && Number.isFinite(month)) {
    return { year, month };
  }

  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

/**
 * Xác định học kỳ và năm học theo múi giờ Việt Nam (Asia/Ho_Chi_Minh):
 * - Tháng 9–12 và tháng 1: Học kỳ 1
 * - Tháng 2–6: Học kỳ 2
 * - Tháng 7–8: Học kỳ 3 (hè)
 */
export function semesterForDate(value?: string | Date | null): SemesterInfo {
  const parsed =
    value instanceof Date
      ? value
      : value
        ? new Date(value)
        : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const { year, month } = parseVietnamYearMonth(date);
  const monthIndex = month - 1;
  const semester = monthIndex >= 8 || monthIndex === 0 ? 1 : monthIndex <= 5 ? 2 : 3;
  const startYear = monthIndex >= 8 ? year : year - 1;
  const endYear = startYear + 1;

  return {
    key: `${startYear}-${semester}`,
    semester,
    startYear,
    endYear,
    label: `Học kỳ ${semester} — Năm học ${startYear}-${endYear}`,
    shortLabel: `HỌC KỲ ${semester} (${startYear}-${endYear})`,
    sort: startYear * 10 + semester,
  };
}
