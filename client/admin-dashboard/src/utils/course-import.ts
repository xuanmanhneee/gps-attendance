export interface CourseImportItem {
  code: string;
  name: string;
  credits?: number;
}

export interface CourseImportDraft {
  courses: CourseImportItem[];
  duplicateCodes: string[];
}

const normalizeHeader = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const parseCredits = (value: unknown): number | undefined => {
  if (value === null || value === undefined || String(value).trim() === '') {
    return undefined;
  }
  const credits = Number(String(value).trim().replace(',', '.'));
  return Number.isInteger(credits) && credits >= 0 && credits <= 30
    ? credits
    : undefined;
};

export const parseCourseImportRows = (rows: unknown[][]): CourseImportDraft => {
  if (rows.length < 2) {
    throw new Error('File cần có tiêu đề và ít nhất một mã học phần.');
  }
  if (rows.length > 1001) {
    throw new Error('Mỗi file chỉ được nhập tối đa 1.000 học phần.');
  }

  const headers = rows[0].map(normalizeHeader);
  const codeColumn = headers.findIndex((header) =>
    ['mahocphan', 'coursecode', 'code'].includes(header),
  );
  const nameColumn = headers.findIndex((header) =>
    ['tenhocphan', 'coursename', 'name'].includes(header),
  );
  const creditsColumn = headers.findIndex((header) =>
    ['tinchi', 'sotinchi', 'credits'].includes(header),
  );

  if (codeColumn < 0 || nameColumn < 0 || creditsColumn < 0) {
    throw new Error(
      'File cần có đủ 3 cột: ma_hoc_phan, ten_hoc_phan, tin_chi.',
    );
  }

  const courses = new Map<string, CourseImportItem>();
  const duplicateCodes: string[] = [];

  for (const [index, row] of rows.slice(1).entries()) {
    const code = String(row[codeColumn] ?? '')
      .trim()
      .toUpperCase();
    if (!code) continue;
    if (code.length > 30) {
      throw new Error(`Mã học phần ở dòng ${index + 2} vượt quá 30 ký tự.`);
    }

    const rawName = String(row[nameColumn] ?? '')
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim();
    if (rawName.length > 180) {
      throw new Error(`Tên học phần ở dòng ${index + 2} vượt quá 180 ký tự.`);
    }
    const name = rawName || code;
    const credits = parseCredits(row[creditsColumn]);

    const existing = courses.get(code);
    if (existing) {
      duplicateCodes.push(code);
      if (existing.name === existing.code && name !== code) {
        existing.name = name;
      }
      if (existing.credits === undefined && credits !== undefined) {
        existing.credits = credits;
      }
      continue;
    }
    courses.set(code, {
      code,
      name,
      ...(credits !== undefined ? { credits } : {}),
    });
  }

  if (courses.size === 0) {
    throw new Error('Không tìm thấy mã học phần hợp lệ trong file.');
  }

  return { courses: [...courses.values()], duplicateCodes };
};
