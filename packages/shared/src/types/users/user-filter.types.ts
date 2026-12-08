export interface UnitFilterStep {
  /** Chọn Unit và tự kéo theo toàn bộ Unit con. */
  include: number[];

  /** Loại bỏ Unit con và toàn bộ subtree của chúng. */
  exclude: number[];
}

export interface TagFilterStep {
  /** Cộng thêm user có các tag này vào tập kết quả. */
  include: number[];

  /** Loại bỏ user có các tag này khỏi tập kết quả. */
  exclude: number[];
}

export interface CodeFilterStep {
  /** Cộng thêm user có các code này vào tập kết quả. */
  include?: string[];
  addCodes?: string[];

  /** Loại bỏ user có các code này khỏi tập kết quả. */
  exclude?: string[];
}

export interface CohortFilterStep {
  /** Chọn các lớp hành chính; khi có include, cohort được chọn thay roster gốc. */
  include: string[];

  /** Loại bỏ toàn bộ user thuộc các lớp này khỏi kết quả. */
  exclude: string[];
}


type RequireAtLeastOne<T, K extends keyof T = keyof T> = Omit<T, K> &
  {
    [P in K]-?: Required<Pick<T, P>> & Partial<Omit<Pick<T, K>, P>>;
  }[K];

/**
 * Tiêu chí lọc user.
 *
 * Phải có ít nhất một trong:
 * - unitFilter
 * - tagFilter
 * - codeFilter
 * - cohortFilter
 *
 * Các filter có thể kết hợp với nhau.
 *
 * Khi có cohortFilter.include, danh sách cohort thay roster lớp học phần.
 * Các include còn lại được UNION vào tập đó.
 * Exclude luôn được áp dụng sau cùng.
 */
export type UserFilterCriteria = RequireAtLeastOne<{
  unitFilter?: UnitFilterStep;
  tagFilter?: TagFilterStep;
  codeFilter?: CodeFilterStep;
  cohortFilter?: CohortFilterStep;
}>;
