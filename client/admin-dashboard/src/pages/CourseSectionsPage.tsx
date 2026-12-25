import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  MdContentCopy,
  MdSearch,
  MdUploadFile,
} from 'react-icons/md';
import DashboardSidebar from '../components/DashboardSidebar';
import { ClassPeriodPresetPicker } from '../components/sessions/ClassPeriodPresetPicker';
import { courseSectionsApi } from '../api/course-sections.api';
import type {
  CourseImportResult,
  CreateCourseSectionInput,
  CourseSectionCreationOptions,
  CourseSectionRoster,
  CourseSectionStudent,
  ImportSectionStudent,
  RosterImportResult,
} from '../api/course-sections.api';
import type { TeachingSectionOption } from '../api/attendance-sessions.api';
import { useAuth } from '../hooks/useAuth';
import {
  DEFAULT_CLASS_PERIOD_END,
  DEFAULT_CLASS_PERIOD_START,
} from '../utils/attendance-sessions/class-periods';
import {
  parseCourseImportRows,
  type CourseImportDraft,
} from '../utils/course-import';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_STUDENTS_PER_IMPORT = 2000;
const MAX_SECTION_CAPACITY = 10_000;
const STUDENTS_PER_PAGE = 10;
const EMPTY_COURSE_IMPORT_DRAFT: CourseImportDraft = {
  courses: [],
  duplicateCodes: [],
};

const createInitialSectionDraft = () => {
  const year = new Date().getFullYear();
  return {
    courseCode: '',
    courseName: '',
    sectionCode: '',
    credits: '',
    academicYear: `${year}-${year + 1}`,
    semester: '1',
    termName: `Học kỳ 1 năm học ${year}-${year + 1}`,
    startDate: `${year}-09-01`,
    endDate: `${year + 1}-01-15`,
    lecturerId: '',
    roomId: '',
    capacity: '',
  };
};

const normalizeHeader = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const cellText = (value: unknown): string => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
  }
  if (typeof value === 'string' || typeof value === 'number')
    return String(value).trim();
  return '';
};

const toIsoDate = (
  year: number,
  month: number,
  day: number,
): string | undefined => {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const dateCellToIso = (value: unknown): string | undefined => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return toIsoDate(
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate(),
    );
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parts = XLSX.SSF.parse_date_code(value);
    if (parts) {
      return toIsoDate(parts.y, parts.m, parts.d);
    }
  }
  const text = cellText(value).split(/[T ]/, 1)[0];
  const isoDate = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoDate) {
    return toIsoDate(
      Number(isoDate[1]),
      Number(isoDate[2]),
      Number(isoDate[3]),
    );
  }
  const localDate = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (localDate) {
    return toIsoDate(
      Number(localDate[3]),
      Number(localDate[2]),
      Number(localDate[1]),
    );
  }
  return undefined;
};

const formatDateOfBirth = (value?: string | null): string => {
  if (!value) return '';
  const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
  const localDate = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (localDate) {
    return `${localDate[1].padStart(2, '0')}/${localDate[2].padStart(2, '0')}/${localDate[3]}`;
  }
  return value;
};

const CourseSectionsPage = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const courseFileInputRef = useRef<HTMLInputElement>(null);
  const [sections, setSections] = useState<TeachingSectionOption[]>([]);
  const [creationOptions, setCreationOptions] =
    useState<CourseSectionCreationOptions>({
      lecturers: [],
      rooms: [],
      courses: [],
      terms: [],
    });
  const [selectedSectionId, setSelectedSectionId] = useState<number | null>(
    null,
  );
  const [sectionPickerQuery, setSectionPickerQuery] = useState('');
  const [isSectionPickerOpen, setIsSectionPickerOpen] = useState(false);
  const [roster, setRoster] = useState<CourseSectionRoster | null>(null);
  const [studentRows, setStudentRows] = useState<ImportSectionStudent[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentPage, setStudentPage] = useState(1);
  const [activeSectionTab, setActiveSectionTab] = useState<
    'roster' | 'schedule' | 'lecturers'
  >('roster');
  const [lecturerSearch, setLecturerSearch] = useState('');
  const [lecturerDraftIds, setLecturerDraftIds] = useState<number[]>([]);
  const [isSavingLecturers, setIsSavingLecturers] = useState(false);
  const [isRosterImportOpen, setIsRosterImportOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [importResult, setImportResult] = useState<RosterImportResult | null>(
    null,
  );
  const [isLoadingSections, setIsLoadingSections] = useState(true);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isUpdatingCapacity, setIsUpdatingCapacity] = useState(false);
  const [isCapacityEditorOpen, setIsCapacityEditorOpen] = useState(false);
  const [capacityDraft, setCapacityDraft] = useState('');
  const [editingStudent, setEditingStudent] = useState<CourseSectionStudent | null>(null);
  const [studentDraft, setStudentDraft] = useState<CourseSectionStudent | null>(null);
  const [isSavingStudent, setIsSavingStudent] = useState(false);
  const [removingStudentId, setRemovingStudentId] = useState<number | null>(null);
  const [isCreateFormOpen, setIsCreateFormOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [sectionDraft, setSectionDraft] = useState(createInitialSectionDraft);
  const [isCourseImportOpen, setIsCourseImportOpen] = useState(false);
  const [courseFileName, setCourseFileName] = useState('');
  const [courseImportDraft, setCourseImportDraft] = useState<CourseImportDraft>(
    EMPTY_COURSE_IMPORT_DRAFT,
  );
  const [courseImportResult, setCourseImportResult] =
    useState<CourseImportResult | null>(null);
  const [isImportingCourses, setIsImportingCourses] = useState(false);
  const [slotDay, setSlotDay] = useState('1');
  const [slotScheduleMode, setSlotScheduleMode] = useState<
    'weekly' | 'specific'
  >('weekly');
  const [slotDate, setSlotDate] = useState('');
  const [slotStart, setSlotStart] = useState(DEFAULT_CLASS_PERIOD_START);
  const [slotEnd, setSlotEnd] = useState(DEFAULT_CLASS_PERIOD_END);
  const [slotRoomId, setSlotRoomId] = useState('');
  const [sectionRoomId, setSectionRoomId] = useState('');
  const [isSavingSectionRoom, setIsSavingSectionRoom] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<number | null>(null);
  const [isSavingSlot, setIsSavingSlot] = useState(false);
  const [savingSlotId, setSavingSlotId] = useState<number | null>(null);

  const selectedSection = useMemo(
    () => sections.find((section) => section.id === selectedSectionId) ?? null,
    [sections, selectedSectionId],
  );

  useEffect(() => {
    setSectionRoomId(selectedSection?.room?.id ? String(selectedSection.room.id) : '');
  }, [selectedSection?.id, selectedSection?.room?.id]);

  const saveSectionRoom = async () => {
    if (!selectedSection) return;
    setIsSavingSectionRoom(true);
    try {
      const nextRoomId = sectionRoomId ? Number(sectionRoomId) : null;
      await courseSectionsApi.updateRoom(selectedSection.id, nextRoomId);
      await loadSections();
      toast.success(
        nextRoomId === null
          ? 'Đã gỡ phòng học mặc định của lớp.'
          : 'Đã cập nhật phòng học mặc định cho lớp học phần.',
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không cập nhật được phòng học cho lớp.',
      );
    } finally {
      setIsSavingSectionRoom(false);
    }
  };
  const sortedTimetable = useMemo(
    () =>
      [...(selectedSection?.timetable ?? [])].sort((first, second) => {
        if (first.scheduledDate && second.scheduledDate) {
          return (
            first.scheduledDate.localeCompare(second.scheduledDate) ||
            first.startMinute - second.startMinute
          );
        }
        if (first.scheduledDate) return -1;
        if (second.scheduledDate) return 1;
        return (
          first.dayOfWeek - second.dayOfWeek ||
          first.startMinute - second.startMinute
        );
      }),
    [selectedSection],
  );
  const sectionPickerMatches = useMemo(() => {
    const query = sectionPickerQuery.trim().toLocaleLowerCase('vi');
    return sections
      .filter((section) =>
        [
          section.course.code,
          section.course.name,
          section.code,
          section.term.name,
          section.term.academicYear,
        ].some((value) => value.toLocaleLowerCase('vi').includes(query)),
      )
      .slice(0, 30);
  }, [sections, sectionPickerQuery]);
  const unsectionedCourseMatches = useMemo(() => {
    const linkedCourseCodes = new Set(
      sections.map((section) => section.course.code.toUpperCase()),
    );
    const query = sectionPickerQuery.trim().toLocaleLowerCase('vi');
    return creationOptions.courses
      .filter(
        (course) =>
          !linkedCourseCodes.has(course.code.toUpperCase()) &&
          [course.code, course.name].some((value) =>
            value.toLocaleLowerCase('vi').includes(query),
          ),
      )
      .slice(0, 30);
  }, [creationOptions.courses, sections, sectionPickerQuery]);
  const filteredStudents = useMemo(() => {
    const query = studentSearch.trim().toLocaleLowerCase('vi');
    if (!query) return roster?.students ?? [];
    return (roster?.students ?? []).filter((student) =>
      [student.code, student.fullname, student.email, student.cohort].some(
        (value) => value?.toLocaleLowerCase('vi').includes(query),
      ),
    );
  }, [roster, studentSearch]);
  const filteredLecturers = useMemo(() => {
    const query = lecturerSearch.trim().toLocaleLowerCase('vi');
    return creationOptions.lecturers.filter((lecturer) =>
      [lecturer.code, lecturer.fullname].some((value) =>
        value.toLocaleLowerCase('vi').includes(query),
      ),
    );
  }, [creationOptions.lecturers, lecturerSearch]);
  const assignedLecturerIds =
    selectedSection?.lecturers?.map(({ id }) => id) ?? [];
  const hasLecturerAssignmentChanges =
    assignedLecturerIds.length !== lecturerDraftIds.length ||
    assignedLecturerIds.some((id) => !lecturerDraftIds.includes(id));
  const totalStudentPages = Math.max(
    1,
    Math.ceil(filteredStudents.length / STUDENTS_PER_PAGE),
  );
  const currentStudentPage = Math.min(studentPage, totalStudentPages);
  const visibleStudents = filteredStudents.slice(
    (currentStudentPage - 1) * STUDENTS_PER_PAGE,
    currentStudentPage * STUDENTS_PER_PAGE,
  );

  const loadSections = async () => {
    try {
      const data = await courseSectionsApi.list();
      setSections(data);
      setSelectedSectionId((current) => current ?? data[0]?.id ?? null);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không tải được danh sách học phần.',
      );
    } finally {
      setIsLoadingSections(false);
    }
  };

  const loadRoster = async (sectionId: number) => {
    setIsLoadingRoster(true);
    try {
      setRoster(await courseSectionsApi.getRoster(sectionId));
    } catch (error) {
      setRoster(null);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không tải được danh sách sinh viên.',
      );
    } finally {
      setIsLoadingRoster(false);
    }
  };

  const loadCreationOptions = async () => {
    try {
      setCreationOptions(await courseSectionsApi.getCreationOptions());
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không tải được danh sách giảng viên/phòng.',
      );
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void loadSections();
      void loadCreationOptions();
    } else setIsLoadingSections(false);
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin && selectedSectionId !== null)
      void loadRoster(selectedSectionId);
  }, [isAdmin, selectedSectionId]);

  useEffect(() => {
    setLecturerDraftIds(
      selectedSection?.lecturers?.map(({ id }) => id) ?? [],
    );
    setLecturerSearch('');
  }, [selectedSection?.id, selectedSection?.lecturers]);

  const downloadTemplate = () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      [
        'Mã',
        'Họ lót',
        'Tên',
        'Email',
        'Ngày sinh',
        'Giới tính',
        'Niên khóa',
        'Lớp sinh hoạt',
        'Hình thức đào tạo',
        'Vai trò',
      ],
      [
        '2312686',
        'Nguyễn Văn',
        'An',
        '2312686@dlu.edu.vn',
        '2005-01-31',
        'Nam',
        '2023-2027',
        'CTK47B',
        'Chính quy',
        'Sinh viên',
      ],
      [
        'GV001',
        'Trần Thị',
        'Bình',
        'binh.tran@dlu.edu.vn',
        '1990-04-12',
        'Nữ',
        '',
        'CTK47B',
        'Chính quy',
        'Giảng viên',
      ],
      [
        'GV002',
        'Lê Văn',
        'Cường',
        'cuong.le@dlu.edu.vn',
        '1988-09-20',
        'Nam',
        '',
        '',
        '',
        'Giảng viên',
      ],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Thanh vien');
    XLSX.writeFile(workbook, 'mau-danh-sach-thanh-vien.xlsx');
  };

  const downloadRosterErrors = () => {
    if (!importResult?.errors.length) return;
    const csvCell = (value: string | number) =>
      `"${String(value).replace(/"/g, '""')}"`;
    const csv = [
      ['Dòng', 'Mã lỗi', 'Lý do'].map(csvCell).join(','),
      ...importResult.errors.map(({ row, code, reason }) =>
        [row, code, reason].map(csvCell).join(','),
      ),
    ].join('\r\n');
    const url = URL.createObjectURL(
      new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'loi-import-thanh-vien.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadTemporaryCredentials = () => {
    if (!importResult?.oneTimeCredentials.length) return;
    const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const csv = [
      ['Mã', 'Tài khoản', 'Mật khẩu tạm'].map(csvCell).join(','),
      ...importResult.oneTimeCredentials.map((credential) =>
        [
          credential.studentCode,
          credential.username,
          credential.temporaryPassword,
        ]
          .map(csvCell)
          .join(','),
      ),
    ].join('\r\n');
    const url = URL.createObjectURL(
      new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mat-khau-tam-thanh-vien.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const copyTemporaryCredentials = async () => {
    if (!importResult?.oneTimeCredentials.length) return;
    const text = importResult.oneTimeCredentials
      .map(
        ({ studentCode, username, temporaryPassword }) =>
          `${studentCode}\t${username}\t${temporaryPassword}`,
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Đã sao chép thông tin tài khoản và mật khẩu tạm.');
    } catch (error) {
      console.error('Không thể sao chép mật khẩu tạm:', error);
      toast.error('Không thể sao chép mật khẩu tạm trên trình duyệt này.');
    }
  };

  const closeRosterImport = () => {
    setIsRosterImportOpen(false);
    setImportResult((current) =>
      current ? { ...current, oneTimeCredentials: [] } : null,
    );
  };

  const downloadCourseTemplate = () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['ma_hoc_phan', 'ten_hoc_phan', 'tin_chi'],
      ['CT1101', 'Nhập môn ngành CNTT', 3],
      ['SHCD01', 'Sinh hoạt công dân 1', 0],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Hoc phan');
    XLSX.writeFile(workbook, 'mau-danh-sach-hoc-phan.xlsx');
  };

  const readCourseFile = async (file?: File) => {
    setCourseImportDraft(EMPTY_COURSE_IMPORT_DRAFT);
    setCourseFileName('');
    setCourseImportResult(null);
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      toast.error('File vượt quá 5 MB.');
      return;
    }

    try {
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: 'array',
        sheetRows: 1002,
      });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) throw new Error('File không có sheet dữ liệu.');
      const rows = XLSX.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[firstSheetName],
        {
          header: 1,
          defval: '',
          blankrows: false,
        },
      );
      const draft = parseCourseImportRows(rows);
      setCourseImportDraft(draft);
      setCourseFileName(file.name);
      toast.success(`Đã đọc ${draft.courses.length} môn học.`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không đọc được file học phần.',
      );
    } finally {
      if (courseFileInputRef.current) courseFileInputRef.current.value = '';
    }
  };

  const importCourses = async () => {
    if (courseImportDraft.courses.length === 0) return;
    setIsImportingCourses(true);
    try {
      const result = await courseSectionsApi.importCourses({
        courses: courseImportDraft.courses,
      });
      setCourseImportResult(result);
      setCourseImportDraft(EMPTY_COURSE_IMPORT_DRAFT);
      setCourseFileName('');
      await loadCreationOptions();
      await loadSections();
      toast.success(`Đã nạp ${result.createdCodes.length} môn học mới.`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không nạp được danh sách học phần.',
      );
    } finally {
      setIsImportingCourses(false);
    }
  };

  const readFile = async (file?: File) => {
    setStudentRows([]);
    setFileName('');
    setImportResult(null);
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      toast.error('File vượt quá 5 MB.');
      return;
    }

    try {
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: 'array',
        sheetRows: MAX_STUDENTS_PER_IMPORT + 2,
      });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) throw new Error('File không có sheet dữ liệu.');
      const sheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: true,
        raw: true,
      });
      if (rows.length < 2)
        throw new Error('File cần có dòng tiêu đề và ít nhất một thành viên.');
      if (rows.length > MAX_STUDENTS_PER_IMPORT + 1) {
        throw new Error(
          `Mỗi lần chỉ nhập tối đa ${MAX_STUDENTS_PER_IMPORT} dòng.`,
        );
      }

      const headers = rows[0].map(normalizeHeader);
      const codeColumn = headers.findIndex((header) =>
        [
          'ma',
          'maso',
          'mssv',
          'masosv',
          'masinhvien',
          'studentcode',
          'studentid',
          'mgv',
          'magv',
          'masogiangvien',
          'magiaovien',
          'lecturercode',
          'teacherid',
          'user',
          'usercode',
          'code',
        ].includes(header),
      );
      if (codeColumn < 0) {
        throw new Error(
          'Không tìm thấy cột Mã. Dùng tiêu đề “Mã”, “MSSV”, “MGV” hoặc “User”.',
        );
      }

      const findColumn = (...names: string[]) =>
        headers.findIndex((header) => names.includes(header));
      const middleNameColumn = findColumn('holot', 'tenlot', 'middlename');
      const firstNameColumn = findColumn(
        'ten',
        'firstname',
        'firstandlastname',
      );
      const fullnameColumn = findColumn(
        'hoten',
        'hovaten',
        'fullname',
        'studentname',
      );
      const usernameColumn = findColumn('username', 'tendangnhap', 'taikhoan');
      const emailColumn = findColumn('email', 'emailaddress', 'mail');
      const dobColumn = headers.findIndex((header) =>
        [
          'ngaysinh',
          'ngaythangnamsinh',
          'dateofbirth',
          'birthdate',
          'dob',
        ].some((name) => header === name || header.startsWith(name)),
      );
      const genderColumn = findColumn('gioitinh', 'gender');
      const academicYearColumn = findColumn(
        'nienkhoa',
        'khoahoc',
        'academicyear',
        'schoolyear',
      );
      const cohortColumn = findColumn(
        'lopsinhhoat',
        'lopsh',
        'lop',
        'lopchunhiem',
        'cohort',
        'class',
        'program',
        'homeroomclass',
      );
      const studyModeColumn = findColumn(
        'hinhthucdaotao',
        'hedaotao',
        'studymode',
        'trainingmode',
      );
      const roleColumn = findColumn('vaitro', 'role');

      const students = rows
        .slice(1)
        .flatMap((row, index): ImportSectionStudent[] => {
          if (!row.some((cell) => cellText(cell).trim())) return [];
          const studentCode = cellText(row[codeColumn]).trim().toUpperCase();
          const middleName =
            middleNameColumn >= 0 ? cellText(row[middleNameColumn]) : '';
          const firstName =
            firstNameColumn >= 0 ? cellText(row[firstNameColumn]) : '';
          const fullname =
            fullnameColumn >= 0 ? cellText(row[fullnameColumn]) : '';
          const username =
            usernameColumn >= 0 ? cellText(row[usernameColumn]) : '';
          const email = emailColumn >= 0 ? cellText(row[emailColumn]) : '';
          const rawDateOfBirth = dobColumn >= 0 ? row[dobColumn] : '';
          const dateOfBirth =
            dateCellToIso(rawDateOfBirth) ?? cellText(rawDateOfBirth);
          const gender = genderColumn >= 0 ? cellText(row[genderColumn]) : '';
          const academicYear =
            academicYearColumn >= 0 ? cellText(row[academicYearColumn]) : '';
          const cohort = cohortColumn >= 0 ? cellText(row[cohortColumn]) : '';
          const studyMode =
            studyModeColumn >= 0 ? cellText(row[studyModeColumn]) : '';
          const role = roleColumn >= 0 ? cellText(row[roleColumn]) : '';
          return [
            {
              studentCode,
              row: index + 2,
              ...(role ? { role } : {}),
              ...(username ? { username } : {}),
              ...(fullname ? { fullname } : {}),
              ...(middleName ? { middleName } : {}),
              ...(firstName ? { firstName } : {}),
              ...(email ? { email } : {}),
              ...(dateOfBirth ? { dateOfBirth } : {}),
              ...(gender ? { gender } : {}),
              ...(academicYear ? { academicYear } : {}),
              ...(cohort ? { cohort } : {}),
              ...(studyMode ? { studyMode } : {}),
            },
          ];
        });
      if (students.length === 0)
        throw new Error('Không tìm thấy dòng thành viên trong file.');

      setStudentRows(students);
      setFileName(file.name);
      toast.success(`Đã đọc ${students.length} dòng thành viên từ file.`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không đọc được file danh sách.',
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const importRoster = async () => {
    if (!selectedSectionId || studentRows.length === 0) return;
    setIsImporting(true);
    try {
      const result = await courseSectionsApi.importRoster(
        selectedSectionId,
        studentRows,
      );
      setImportResult(result);
      if (result.errors.length === 0) {
        setStudentRows([]);
        setFileName('');
      }
      await loadRoster(selectedSectionId);
      await loadSections();
      toast.success(
        `Đã ghi danh ${result.studentsEnrolled} sinh viên, phân công ${result.lecturersAssigned} giảng viên.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không nhập được danh sách sinh viên.',
      );
    } finally {
      setIsImporting(false);
    }
  };

  const resetSlotDraft = () => {
    setSlotDay('1');
    setSlotScheduleMode('weekly');
    setSlotDate('');
    setSlotStart(DEFAULT_CLASS_PERIOD_START);
    setSlotEnd(DEFAULT_CLASS_PERIOD_END);
    setSlotRoomId('');
    setEditingSlotId(null);
  };

  const toMinutes = (time: string) => {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  };

  const formatMinutes = (minutes: number) =>
    `${Math.floor(minutes / 60)
      .toString()
      .padStart(2, '0')}:${(minutes % 60).toString().padStart(2, '0')}`;

  const editTimetableSlot = (
    slot: TeachingSectionOption['timetable'][number],
  ) => {
    setEditingSlotId(slot.id);
    setSlotDay(String(slot.dayOfWeek));
    setSlotScheduleMode(slot.scheduledDate ? 'specific' : 'weekly');
    setSlotDate(slot.scheduledDate ?? '');
    setSlotStart(formatMinutes(slot.startMinute));
    setSlotEnd(formatMinutes(slot.endMinute));
    setSlotRoomId(slot.room?.id ? String(slot.room.id) : '');
  };

  const saveCapacity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedSectionId) return;
    const capacity = Number(capacityDraft);
    if (
      !Number.isInteger(capacity) ||
      capacity < (roster?.students.length ?? 0) ||
      capacity < 1 ||
      capacity > MAX_SECTION_CAPACITY
    ) {
      toast.error(
        `Sức chứa phải từ ${Math.max(roster?.students.length ?? 0, 1)} đến ${MAX_SECTION_CAPACITY}.`,
      );
      return;
    }

    setIsUpdatingCapacity(true);
    try {
      await courseSectionsApi.setCapacity(selectedSectionId, capacity);
      await loadRoster(selectedSectionId);
      setIsCapacityEditorOpen(false);
      toast.success('Đã cập nhật sức chứa lớp.');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không cập nhật được sức chứa lớp.',
      );
    } finally {
      setIsUpdatingCapacity(false);
    }
  };

  const saveLecturerAssignments = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!selectedSectionId) return;

    setIsSavingLecturers(true);
    try {
      await courseSectionsApi.setLecturers(
        selectedSectionId,
        lecturerDraftIds,
      );
      await loadSections();
      await loadRoster(selectedSectionId);
      toast.success('Đã cập nhật phân công giảng viên cho lớp.');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không cập nhật được phân công giảng viên.',
      );
    } finally {
      setIsSavingLecturers(false);
    }
  };

  const saveStudentProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedSectionId || !studentDraft) return;
    setIsSavingStudent(true);
    try {
      await courseSectionsApi.updateStudent(selectedSectionId, studentDraft.id, {
        fullname: studentDraft.fullname.trim(),
        dateOfBirth: studentDraft.dateOfBirth || null,
        gender: studentDraft.gender?.trim() || null,
        cohort: studentDraft.cohort?.trim() || null,
        email: studentDraft.email?.trim() || null,
      });
      await loadRoster(selectedSectionId);
      setEditingStudent(null);
      setStudentDraft(null);
      toast.success('Đã cập nhật hồ sơ sinh viên trên toàn hệ thống.');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không cập nhật được hồ sơ sinh viên.',
      );
    } finally {
      setIsSavingStudent(false);
    }
  };

  const removeStudent = async (student: CourseSectionStudent) => {
    if (!selectedSectionId) return;
    if (
      !window.confirm(
        `Gỡ ${student.fullname} (${student.code}) khỏi lớp học phần này? Lịch sử điểm danh sẽ được giữ nguyên.`,
      )
    ) {
      return;
    }
    setRemovingStudentId(student.id);
    try {
      await courseSectionsApi.removeStudent(selectedSectionId, student.id);
      await loadRoster(selectedSectionId);
      await loadSections();
      toast.success(`Đã gỡ ${student.code} khỏi lớp học phần.`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không gỡ được sinh viên khỏi lớp.',
      );
    } finally {
      setRemovingStudentId(null);
    }
  };

  const saveTimetableSlot = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedSectionId) return;

    const startMinute = toMinutes(slotStart);
    const endMinute = toMinutes(slotEnd);
    if (endMinute <= startMinute) {
      toast.error('Giờ kết thúc phải sau giờ bắt đầu.');
      return;
    }
    if (slotScheduleMode === 'specific' && !slotDate) {
      toast.error('Chọn ngày cụ thể của buổi học.');
      return;
    }

    setIsSavingSlot(true);
    try {
      const roomId = slotRoomId ? Number(slotRoomId) : undefined;
      const scheduledDate = slotScheduleMode === 'specific' ? slotDate : null;
      const dayOfWeek =
        slotScheduleMode === 'specific'
          ? new Date(`${slotDate}T00:00:00Z`).getUTCDay() || 7
          : Number(slotDay);
      if (editingSlotId !== null) {
        await courseSectionsApi.updateTimetableSlot(
          selectedSectionId,
          editingSlotId,
          {
            dayOfWeek,
            scheduledDate,
            startMinute,
            endMinute,
            roomId: roomId ?? null,
          },
        );
      } else {
        await courseSectionsApi.createTimetableSlot(selectedSectionId, {
          ...(slotScheduleMode === 'weekly'
            ? { dayOfWeek }
            : { scheduledDate: slotDate }),
          startMinute,
          endMinute,
          ...(roomId !== undefined ? { roomId } : {}),
        });
      }
      await loadSections();
      resetSlotDraft();
      toast.success(
        editingSlotId === null ? 'Đã thêm ca học.' : 'Đã cập nhật ca học.',
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không lưu được ca học.',
      );
    } finally {
      setIsSavingSlot(false);
    }
  };

  const deleteTimetableSlot = async (slotId: number) => {
    if (!selectedSectionId) return;
    if (!window.confirm('Bạn có chắc muốn xóa ca học này?')) return;

    setSavingSlotId(slotId);
    try {
      await courseSectionsApi.deleteTimetableSlot(selectedSectionId, slotId);
      await loadSections();
      if (editingSlotId === slotId) resetSlotDraft();
      toast.success('Đã xóa ca học.');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không xóa được ca học.',
      );
    } finally {
      setSavingSlotId(null);
    }
  };

  const startCourseSectionCreation = (
    course: CourseSectionCreationOptions['courses'][number],
  ) => {
    setSectionDraft({
      ...createInitialSectionDraft(),
      courseCode: course.code,
      courseName: course.name,
      credits: course.credits === null ? '' : String(course.credits),
    });
    setIsSectionPickerOpen(false);
    setSectionPickerQuery('');
    setIsCreateFormOpen(true);
  };

  const createSection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sectionDraft.endDate < sectionDraft.startDate) {
      toast.error('Ngày kết thúc học kỳ phải từ ngày bắt đầu trở đi.');
      return;
    }
    const input: CreateCourseSectionInput = {
      courseCode: sectionDraft.courseCode.trim(),
      courseName: sectionDraft.courseName.trim(),
      sectionCode: sectionDraft.sectionCode.trim(),
      academicYear: sectionDraft.academicYear.trim(),
      semester: Number(sectionDraft.semester),
      termName: sectionDraft.termName.trim(),
      startDate: sectionDraft.startDate,
      endDate: sectionDraft.endDate,
      ...(sectionDraft.credits !== ''
        ? { credits: Number(sectionDraft.credits) }
        : {}),
      ...(sectionDraft.lecturerId
        ? { lecturerId: Number(sectionDraft.lecturerId) }
        : {}),
      ...(sectionDraft.roomId ? { roomId: Number(sectionDraft.roomId) } : {}),
      ...(sectionDraft.capacity
        ? { capacity: Number(sectionDraft.capacity) }
        : {}),
    };
    setIsCreating(true);
    try {
      const created = await courseSectionsApi.create(input);
      await loadSections();
      setSelectedSectionId(created.id);
      setSectionDraft(createInitialSectionDraft());
      setIsCreateFormOpen(false);
      toast.success(`Đã tạo lớp ${created.course.code} · ${created.code}.`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không tạo được lớp học phần.',
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-screen bg-gray-100 font-sans text-gray-900">
      <DashboardSidebar user={user} onLogout={handleLogout} />
      <main className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6">
        <div className="mx-auto max-w-[1500px]">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Danh sách học phần</h1>
            <p className="mt-1 text-sm text-slate-600">
              Quản lý lớp học phần, lịch học, giảng viên và danh sách sinh viên; có thể tạo tài khoản mới khi nhập file đủ thông tin.
            </p>
          </div>
          <div className="flex gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setIsCourseImportOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  <MdUploadFile aria-hidden="true" />
                  Nạp mã học phần
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreateFormOpen(true)}
                  className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  + Tạo lớp học phần
                </button>
              </>
            )}
          </div>
        </header>

        {isCourseImportOpen && isAdmin && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
            <section className="my-auto w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl md:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    Nạp danh mục học phần
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Nạp danh mục môn học từ file Excel/CSV với ba cột thông tin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCourseImportOpen(false)}
                  aria-label="Đóng"
                  className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100"
                >
                  ✕
                </button>
              </div>

              <button
                type="button"
                onClick={downloadCourseTemplate}
                className="mt-4 text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
              >
                Tải file mẫu danh sách học phần
              </button>
              <p className="mt-2 text-xs text-slate-500">
                File gồm đúng các cột ma_hoc_phan, ten_hoc_phan, tin_chi. Tác
                giả và thời gian tạo được ghi tự động theo tài khoản đang nạp;
                không lấy từ file.
              </p>
              <label
                htmlFor="course-file"
                className="mt-4 flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-blue-400 hover:bg-blue-50"
              >
                <span className="text-sm font-medium text-slate-800">
                  Chọn file Excel/CSV danh mục học phần
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  .xlsx, .xls hoặc .csv · tối đa 5 MB · tối đa 1.000 dòng
                </span>
                <input
                  ref={courseFileInputRef}
                  id="course-file"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="sr-only"
                  onChange={(event) =>
                    void readCourseFile(event.target.files?.[0])
                  }
                />
              </label>

              {courseFileName && (
                <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-slate-50 p-3">
                  <p className="truncate text-sm font-medium">
                    {courseFileName}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-700">
                    <span>
                      Học phần:{' '}
                      <strong>{courseImportDraft.courses.length}</strong>
                    </span>
                    <span>
                      Mã trùng trong file:{' '}
                      <strong>{courseImportDraft.duplicateCodes.length}</strong>
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-700">
                      Xem trước học phần (tối đa 8)
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {courseImportDraft.courses.slice(0, 8).map((course) => (
                        <span
                          key={course.code}
                          className="rounded bg-white px-2 py-1 text-xs text-slate-700"
                        >
                          <span className="font-mono">{course.code}</span> —{' '}
                          {course.name} · {course.credits ?? 'TC chưa rõ'} TC
                        </span>
                      ))}
                      {courseImportDraft.courses.length > 8 && (
                        <span className="px-1 py-1 text-xs text-slate-500">
                          +{courseImportDraft.courses.length - 8} môn
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {courseImportResult && (
                <div className="mt-4 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="font-semibold text-emerald-800">
                    Học phần mới: {courseImportResult.createdCodes.length}
                  </p>
                  <p className="text-slate-600">
                    Học phần đã có: {courseImportResult.existingCodes.length}
                  </p>
                  {courseImportResult.duplicateCodes.length > 0 && (
                    <p className="text-amber-800">
                      Mã học phần trùng trong file:{' '}
                      {courseImportResult.duplicateCodes.join(', ')}
                    </p>
                  )}
                  {courseImportResult.createdCourses.map((course) => (
                    <p key={course.code} className="text-xs text-slate-600">
                      <span className="font-mono">{course.code}</span> · Tác
                      giả:{' '}
                      <span className="font-mono">
                        {course.createdByCode ?? '—'}
                      </span>{' '}
                      · Tạo lúc:{' '}
                      {new Date(course.createdAt).toLocaleString('vi-VN')}
                    </p>
                  ))}
                </div>
              )}

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCourseImportOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  onClick={() => void importCourses()}
                  disabled={
                    courseImportDraft.courses.length === 0 || isImportingCourses
                  }
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isImportingCourses
                    ? 'Đang nạp…'
                    : `Xác nhận nạp ${courseImportDraft.courses.length} học phần`}
                </button>
              </div>
            </section>
          </div>
        )}

        {isCreateFormOpen && isAdmin && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
            <form
              onSubmit={createSection}
              className="my-auto w-full max-w-3xl rounded-2xl bg-white p-5 shadow-2xl md:p-7"
            >
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Tạo lớp học phần</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Nhập thông tin môn học, lớp và học kỳ để đăng ký lớp mới.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateFormOpen(false)}
                  className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100"
                  aria-label="Đóng biểu mẫu"
                >
                  ✕
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">
                  Mã môn học *
                  <input
                    required
                    list="course-code-options"
                    maxLength={30}
                    value={sectionDraft.courseCode}
                    onChange={(event) => {
                      const courseCode = event.target.value;
                      const existingCourse = creationOptions.courses.find(
                        (course) => course.code === courseCode.trim(),
                      );
                      setSectionDraft({
                        ...sectionDraft,
                        courseCode,
                        ...(existingCourse
                          ? {
                              courseName: existingCourse.name,
                              credits:
                                existingCourse.credits?.toString() ??
                                sectionDraft.credits,
                            }
                          : {}),
                      });
                    }}
                    placeholder="VD: CNTT101"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                  <datalist id="course-code-options">
                    {creationOptions.courses.map((course) => (
                      <option key={course.id} value={course.code}>
                        {course.name}
                      </option>
                    ))}
                  </datalist>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Tên môn học *
                  <input
                    required
                    maxLength={180}
                    value={sectionDraft.courseName}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        courseName: event.target.value,
                      })
                    }
                    placeholder="VD: Nhập môn Công nghệ thông tin"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Mã lớp học phần *
                  <input
                    required
                    maxLength={50}
                    value={sectionDraft.sectionCode}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        sectionCode: event.target.value,
                      })
                    }
                    placeholder="VD: CNTT101-01"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Số tín chỉ
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={sectionDraft.credits}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        credits: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Năm học *
                  <input
                    required
                    maxLength={20}
                    value={sectionDraft.academicYear}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        academicYear: event.target.value,
                      })
                    }
                    placeholder="2026-2027"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Học kỳ *
                  <select
                    required
                    value={sectionDraft.semester}
                    onChange={(event) => {
                      const semester = event.target.value;
                      setSectionDraft({
                        ...sectionDraft,
                        semester,
                        termName: `Học kỳ ${semester} năm học ${sectionDraft.academicYear}`,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-blue-500"
                  >
                    <option value="1">Học kỳ 1</option>
                    <option value="2">Học kỳ 2</option>
                    <option value="3">Học kỳ hè</option>
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Tên học kỳ *
                  <input
                    required
                    maxLength={100}
                    value={sectionDraft.termName}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        termName: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Ngày bắt đầu *
                  <input
                    required
                    type="date"
                    max={sectionDraft.endDate}
                    value={sectionDraft.startDate}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        startDate: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Ngày kết thúc *
                  <input
                    required
                    type="date"
                    min={sectionDraft.startDate}
                    value={sectionDraft.endDate}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        endDate: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Giảng viên
                  <select
                    value={sectionDraft.lecturerId}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        lecturerId: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-blue-500"
                  >
                    <option value="">Chưa phân công</option>
                    {creationOptions.lecturers.map((lecturer) => (
                      <option key={lecturer.id} value={lecturer.id}>
                        {lecturer.fullname} ({lecturer.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Phòng học
                  <select
                    value={sectionDraft.roomId}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        roomId: event.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-blue-500"
                  >
                    <option value="">Chưa chọn phòng</option>
                    {creationOptions.rooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.code === room.name
                          ? room.code
                          : `${room.code} · ${room.name}`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Sức chứa tối đa
                  <input
                    type="number"
                    min={1}
                    max={MAX_SECTION_CAPACITY}
                    value={sectionDraft.capacity}
                    onChange={(event) =>
                      setSectionDraft({
                        ...sectionDraft,
                        capacity: event.target.value,
                      })
                    }
                    placeholder="Tối đa 10.000"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500"
                  />
                </label>
              </div>

              <p className="mt-4 rounded-lg bg-blue-50 p-3 text-xs text-blue-800">
                Môn học được dùng lại theo mã môn; học kỳ được dùng lại theo năm
                học và số học kỳ. Nếu chưa tồn tại, hệ thống sẽ tạo mới.
              </p>
              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateFormOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isCreating ? 'Đang tạo…' : 'Tạo lớp học phần'}
                </button>
              </div>
            </form>
          </div>
        )}

        {!isAdmin ? (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            Chức năng quản lý danh sách học phần chỉ dành cho quản trị viên.
          </p>
        ) : (
          <div className="space-y-5">
            <section className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                    01
                  </span>
                  <div>
                    <label
                      htmlFor="course-section"
                      className="block text-base font-semibold text-slate-900"
                    >
                      Chọn học phần
                    </label>
                    <p className="text-sm text-slate-500">
                      Chọn lớp để xem lịch học và quản lý danh sách sinh viên.
                    </p>
                  </div>
                </div>
                <div
                  className="relative"
                  onBlur={(event) => {
                    const nextTarget = event.relatedTarget;
                    if (
                      !(nextTarget instanceof Node) ||
                      !event.currentTarget.contains(nextTarget)
                    ) {
                      setIsSectionPickerOpen(false);
                    }
                  }}
                >
                  <input
                    id="course-section"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={isSectionPickerOpen}
                    aria-controls="course-section-options"
                    value={
                      isSectionPickerOpen
                        ? sectionPickerQuery
                        : selectedSection
                          ? `${selectedSection.course.code} · ${selectedSection.course.name} — ${selectedSection.code} (${selectedSection.term.name})`
                          : ''
                    }
                    onFocus={() => {
                      setSectionPickerQuery('');
                      setIsSectionPickerOpen(true);
                    }}
                    onChange={(event) => {
                      setSectionPickerQuery(event.target.value);
                      setIsSectionPickerOpen(true);
                    }}
                    placeholder={
                      isLoadingSections
                        ? 'Đang tải danh sách…'
                        : 'Nhập mã hoặc tên học phần để tìm kiếm'
                    }
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                  {isSectionPickerOpen && (
                    <div
                      id="course-section-options"
                      role="listbox"
                      className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
                    >
                      {sectionPickerMatches.map((section) => (
                        <button
                          key={`section-${section.id}`}
                          type="button"
                          role="option"
                          aria-selected={section.id === selectedSectionId}
                          onClick={() => {
                            setSelectedSectionId(section.id);
                            setSectionPickerQuery('');
                            setIsSectionPickerOpen(false);
                            setStudentSearch('');
                            setStudentPage(1);
                          }}
                          className="block w-full px-3 py-2 text-left text-sm text-slate-800 hover:bg-blue-50"
                        >
                          <span className="flex items-center justify-between gap-3">
                            <span>
                              <span className="font-mono">{section.course.code}</span>
                              {' · '}{section.course.name} —{' '}
                              <span className="font-mono">{section.code}</span> ({section.term.name})
                            </span>
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">Đã mở lớp</span>
                          </span>
                        </button>
                      ))}
                      {unsectionedCourseMatches.map((course) => (
                        <button
                          key={`course-${course.id}`}
                          type="button"
                          role="option"
                          aria-selected="false"
                          onClick={() => startCourseSectionCreation(course)}
                          className="block w-full border-t border-slate-100 px-3 py-2 text-left text-sm text-slate-800 hover:bg-amber-50"
                        >
                          <span className="font-mono">{course.code}</span> ·{' '}
                          {course.name}
                          <span className="mt-0.5 block text-xs text-amber-700">
                            Chưa mở lớp · Chọn để tạo lớp học phần
                          </span>
                        </button>
                      ))}
                      {sectionPickerMatches.length === 0 &&
                        unsectionedCourseMatches.length === 0 && (
                          <p className="px-3 py-2 text-sm text-slate-500">
                            Không tìm thấy học phần phù hợp.
                          </p>
                        )}
                    </div>
                  )}
                </div>
                {selectedSection && (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                      Đã mở lớp
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1">
                      Năm học {selectedSection.term.academicYear}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1">
                      Học kỳ {selectedSection.term.semester}
                    </span>
                    <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">
                      {selectedSection.activeEnrollmentCount} sinh viên
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 ${
                        assignedLecturerIds.length
                          ? 'bg-blue-50 text-blue-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {assignedLecturerIds.length
                        ? `Đã phân công ${assignedLecturerIds.length} giảng viên`
                        : 'Chưa phân công giảng viên'}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 ${
                        selectedSection.room
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {selectedSection.room
                        ? `Phòng: ${selectedSection.room.code === selectedSection.room.name ? selectedSection.room.code : `${selectedSection.room.code} — ${selectedSection.room.name}`}`
                        : 'Chưa gán phòng mặc định'}
                    </span>
                  </div>
                )}
                {selectedSection && isAdmin && (
                  <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-green-200 bg-green-50/50 p-3">
                    <label className="min-w-[220px] flex-1 text-xs font-semibold text-green-900">
                      Phòng học mặc định của lớp học phần
                      <select
                        value={sectionRoomId}
                        onChange={(event) => setSectionRoomId(event.target.value)}
                        className="mt-1 h-9 w-full rounded-lg border border-green-200 bg-white px-3 text-sm font-normal text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100"
                      >
                        <option value="">Chưa gán phòng</option>
                        {creationOptions.rooms.map((room) => (
                          <option key={room.id} value={room.id}>
                            {room.code === room.name
                              ? room.code
                              : `${room.code} — ${room.name}`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={
                        isSavingSectionRoom ||
                        sectionRoomId ===
                          (selectedSection.room?.id
                            ? String(selectedSection.room.id)
                            : '')
                      }
                      onClick={() => void saveSectionRoom()}
                      className="h-9 rounded-lg bg-emerald-700 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingSectionRoom ? 'Đang lưu…' : 'Lưu phòng'}
                    </button>
                  </div>
                )}
              </div>

              {selectedSection && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
                  <div className="flex gap-1" role="tablist" aria-label="Nội dung lớp học phần">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeSectionTab === 'roster'}
                      onClick={() => setActiveSectionTab('roster')}
                      className={`border-b-2 px-3 py-2.5 text-sm font-semibold ${activeSectionTab === 'roster' ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                    >
                      Danh sách lớp ({roster?.section.id === selectedSection.id ? roster.students.length : selectedSection.activeEnrollmentCount} SV)
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeSectionTab === 'schedule'}
                      onClick={() => setActiveSectionTab('schedule')}
                      className={`border-b-2 px-3 py-2.5 text-sm font-semibold ${activeSectionTab === 'schedule' ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                    >
                      Lịch học ({selectedSection.timetable.length} ca)
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeSectionTab === 'lecturers'}
                        onClick={() => setActiveSectionTab('lecturers')}
                        className={`border-b-2 px-3 py-2.5 text-sm font-semibold ${activeSectionTab === 'lecturers' ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                      >
                        Giảng viên ({assignedLecturerIds.length})
                      </button>
                    )}
                  </div>
                  {activeSectionTab === 'roster' && (
                    <button
                      type="button"
                      onClick={() => setIsRosterImportOpen(true)}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                    >
                      <MdUploadFile aria-hidden="true" />
                      Nhập Excel / CSV
                    </button>
                  )}
                </div>
              )}

              {selectedSection && activeSectionTab === 'schedule' && (
                <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  {roster?.section.id === selectedSection.id &&
                    (roster.section.lecturers.length > 0 ||
                      roster.section.lecturer) && (
                      <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-950">
                        <p className="font-semibold">Giảng viên phụ trách</p>
                        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                          {(roster.section.lecturers.length
                            ? roster.section.lecturers
                            : [roster.section.lecturer!]
                          ).map((lecturer) => (
                            <li key={lecturer.id}>
                              {lecturer.fullname} ({lecturer.code})
                              {lecturer.homeroomClass && (
                                <span className="ml-1 text-blue-800">
                                  · Chủ nhiệm: {lecturer.homeroomClass}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                      02
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Thiết lập buổi học
                      </h2>
                      <p className="text-sm text-slate-500">
                        Tạo lịch lặp hằng tuần hoặc một buổi theo ngày cụ thể;
                        giờ và phòng được cấu hình riêng cho từng ca.
                      </p>
                    </div>
                  </div>
                  <ClassPeriodPresetPicker
                    startTime={slotStart}
                    endTime={slotEnd}
                    onSelect={({ startTime, endTime }) => {
                      setSlotStart(startTime);
                      setSlotEnd(endTime);
                    }}
                  />
                  <form
                    onSubmit={(event) => void saveTimetableSlot(event)}
                    className="grid gap-3 md:grid-cols-3 2xl:grid-cols-6"
                  >
                    <label className="text-sm font-medium text-slate-700">
                      Kiểu lịch học
                      <select
                        value={slotScheduleMode}
                        onChange={(event) =>
                          setSlotScheduleMode(
                            event.target.value as 'weekly' | 'specific',
                          )
                        }
                        className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="weekly">Lặp hằng tuần theo Thứ</option>
                        <option value="specific">
                          Một buổi theo ngày cụ thể
                        </option>
                      </select>
                    </label>
                    {slotScheduleMode === 'weekly' ? (
                      <label className="text-sm font-medium text-slate-700">
                        Thứ
                        <select
                          value={slotDay}
                          onChange={(event) => setSlotDay(event.target.value)}
                          className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        >
                          <option value="1">Thứ 2</option>
                          <option value="2">Thứ 3</option>
                          <option value="3">Thứ 4</option>
                          <option value="4">Thứ 5</option>
                          <option value="5">Thứ 6</option>
                          <option value="6">Thứ 7</option>
                          <option value="7">Chủ nhật</option>
                        </select>
                      </label>
                    ) : (
                      <label className="text-sm font-medium text-slate-700">
                        Ngày học cụ thể
                        <input
                          required
                          type="date"
                          min={selectedSection.term.startDate.slice(0, 10)}
                          max={selectedSection.term.endDate.slice(0, 10)}
                          value={slotDate}
                          onChange={(event) => setSlotDate(event.target.value)}
                          className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                      </label>
                    )}
                    <label className="text-sm font-medium text-slate-700">
                      Phòng học
                      <select
                        value={slotRoomId}
                        onChange={(event) => setSlotRoomId(event.target.value)}
                        className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="">Dùng phòng mặc định của lớp</option>
                        {creationOptions.rooms.map((room) => (
                          <option key={room.id} value={room.id}>
                            {room.code === room.name
                              ? room.code
                              : `${room.code} — ${room.name}`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm font-medium text-slate-700">
                      Bắt đầu
                      <input
                        required
                        type="time"
                        value={slotStart}
                        onChange={(event) => setSlotStart(event.target.value)}
                        className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <label className="text-sm font-medium text-slate-700">
                      Kết thúc
                      <input
                        required
                        type="time"
                        value={slotEnd}
                        onChange={(event) => setSlotEnd(event.target.value)}
                        className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <div className="flex items-end gap-2 md:col-span-3 2xl:col-span-1">
                      <button
                        type="submit"
                        disabled={isSavingSlot}
                        className="h-10 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {isSavingSlot
                          ? 'Đang lưu…'
                          : editingSlotId === null
                            ? 'Thêm ca học'
                            : 'Lưu thay đổi'}
                      </button>
                      {editingSlotId !== null && (
                        <button
                          type="button"
                          onClick={resetSlotDraft}
                          className="h-10 rounded-lg border border-slate-300 px-3 text-sm hover:bg-slate-50"
                        >
                          Hủy sửa
                        </button>
                      )}
                    </div>
                  </form>
                  {selectedSection.timetable.length === 0 ? (
                    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                      Lớp chưa có ca học nên chưa xuất hiện khi tạo phiên điểm danh.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full min-w-[720px] text-left text-sm">
                        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2.5">Ngày / Thứ</th>
                            <th className="px-3 py-2.5">Khung giờ</th>
                            <th className="px-3 py-2.5">Phòng học</th>
                            <th className="px-3 py-2.5">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sortedTimetable.map((slot) => (
                            <tr key={slot.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2.5">
                                <span className="font-medium">
                                  {slot.scheduledDate
                                    ? new Date(`${slot.scheduledDate}T00:00:00Z`).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                                    : slot.dayOfWeek === 7
                                      ? 'Chủ nhật'
                                      : `Thứ ${slot.dayOfWeek + 1}`}
                                </span>
                                <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${slot.scheduledDate ? 'bg-violet-100 text-violet-800' : 'bg-blue-100 text-blue-800'}`}>
                                  {slot.scheduledDate ? 'Buổi cụ thể' : 'Lặp hằng tuần'}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5">
                                {formatMinutes(slot.startMinute)}–{formatMinutes(slot.endMinute)}
                              </td>
                              <td className="px-3 py-2.5 text-slate-600">
                                {slot.room
                                  ? slot.room.code === slot.room.name
                                    ? slot.room.code
                                    : `${slot.room.code} · ${slot.room.name}`
                                  : 'Phòng mặc định của lớp'}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex gap-2">
                                  <button type="button" onClick={() => editTimetableSlot(slot)} className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50">Sửa</button>
                                  <button type="button" disabled={savingSlotId === slot.id} onClick={() => void deleteTimetableSlot(slot.id)} className="rounded border border-rose-200 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                                    {savingSlotId === slot.id ? 'Đang xóa…' : 'Xóa'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {isRosterImportOpen && selectedSection && (
                <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-4">
                <section className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl">
                <header className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Nhập thành viên lớp (Sinh viên &amp; Giảng viên)
                    </h2>
                    <p className="text-sm text-slate-600">
                      Mã sinh viên bắt đầu bằng số, mã giảng viên bắt đầu bằng
                      chữ. Với giảng viên, cột Lớp ghi lớp chủ nhiệm nếu có. Tối
                      đa 2.000 dòng và 5 MB mỗi file; nếu cột Vai trò có giá
                      trị, vai trò phải khớp với mã.
                    </p>
                  </div>
                  <button type="button" onClick={closeRosterImport} aria-label="Đóng nhập roster" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">Đóng</button>
                </header>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={downloadTemplate}
                    className="text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
                  >
                    Tải file mẫu Excel
                  </button>
                  <label
                    htmlFor="roster-file"
                    className="flex min-w-[260px] flex-1 cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 transition hover:border-blue-400 hover:bg-blue-50"
                  >
                    <span className="text-sm font-medium text-slate-800">{fileName || 'Chọn file danh sách'}</span>
                    <span className="text-xs text-slate-500">.xlsx, .xls, .csv · 5 MB</span>
                    <input
                      ref={fileInputRef}
                      id="roster-file"
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="sr-only"
                      onChange={(event) =>
                        void readFile(event.target.files?.[0])
                      }
                    />
                  </label>

                  {fileName && (
                    <div className="mt-4 rounded-lg bg-slate-50 p-3">
                      <p className="truncate text-sm font-medium">{fileName}</p>
                      <p className="mt-1 text-sm text-slate-600">
                        Đã đọc {studentRows.length} hồ sơ · xem trước tối đa 8
                        hồ sơ:
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {studentRows.slice(0, 8).map((student, index) => (
                          <div
                            key={`${student.studentCode}-${index}`}
                            className="rounded bg-white px-2 py-1.5 text-sm text-slate-700"
                          >
                            <p>
                              <span className="font-mono">
                                {student.studentCode}
                              </span>
                              {' · '}
                              {student.fullname ||
                                [student.middleName, student.firstName]
                                  .filter(Boolean)
                                  .join(' ') ||
                                'Chưa có họ tên'}
                              {' · '}
                              {student.role ||
                                (/^\d/.test(student.studentCode)
                                  ? 'Sinh viên'
                                  : /^[A-Za-z]/.test(student.studentCode)
                                    ? 'Giảng viên'
                                    : 'Chưa xác định vai trò')}
                            </p>
                            <p className="mt-0.5 text-slate-500">
                              {formatDateOfBirth(student.dateOfBirth) ||
                                'Chưa có ngày sinh'}
                              {' · '}
                              {student.gender || 'Chưa có giới tính'}
                              {' · '}
                              {student.academicYear || 'Chưa có niên khóa'}
                              {' · '}
                              {student.cohort || 'Chưa có lớp sinh hoạt'}
                              {' · '}
                              {student.studyMode || 'Chưa có hình thức đào tạo'}
                              {' · '}
                              {student.email ||
                                `${student.studentCode}@dlu.edu.vn`}
                            </p>
                          </div>
                        ))}
                        {studentRows.length > 8 && (
                          <span className="px-1 py-1 text-sm text-slate-500">
                            +{studentRows.length - 8} hồ sơ
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void importRoster()}
                    disabled={
                      !selectedSectionId ||
                      studentRows.length === 0 ||
                      isImporting
                    }
                    className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isImporting
                      ? 'Đang nhập…'
                      : `Nhập vào lớp${studentRows.length ? ` (${studentRows.length})` : ''}`}
                  </button>

                  {importResult && (
                    <div className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                      <p className="font-semibold text-slate-900">Kết quả · đã xử lý {importResult.totalRows} dòng</p>
                      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        <div className="rounded-md bg-emerald-100 p-2 text-emerald-900"><span className="block text-xs">Ghi danh SV</span><strong className="text-lg">{importResult.studentsEnrolled}</strong></div>
                        <div className="rounded-md bg-blue-100 p-2 text-blue-900"><span className="block text-xs">Phân công GV</span><strong className="text-lg">{importResult.lecturersAssigned}</strong></div>
                        <div className="rounded-md bg-violet-100 p-2 text-violet-900"><span className="block text-xs">Tài khoản mới</span><strong className="text-lg">{importResult.createdAccounts}</strong></div>
                        <div className="rounded-md bg-amber-100 p-2 text-amber-900"><span className="block text-xs">Dòng lỗi</span><strong className="text-lg">{importResult.errors.length}</strong></div>
                      </div>
                      <p className="text-xs text-slate-600">Hồ sơ tài khoản cập nhật: {importResult.updatedAccounts}</p>
                      {importResult.createdAccountCodes.length > 0 && (
                        <p className="text-emerald-800">
                          Đã tạo tài khoản mới:{' '}
                          {importResult.createdAccountCodes.join(', ')}
                        </p>
                      )}
                      {importResult.oneTimeCredentials.length > 0 && (
                        <div className="rounded-md border border-amber-300 bg-amber-50 p-3">
                          <p className="font-semibold text-amber-950">
                            Thông tin kích hoạt chỉ hiển thị lần này
                          </p>
                          <p className="mt-1 text-amber-900">
                            Chuyển an toàn cho người dùng. Mật khẩu sẽ không
                            xuất hiện khi import lại.
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button type="button" onClick={() => void copyTemporaryCredentials()} className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-950">
                              <MdContentCopy aria-hidden="true" /> Sao chép
                            </button>
                            <button type="button" onClick={downloadTemporaryCredentials} className="rounded border border-amber-400 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-950">
                              Tải CSV mật khẩu tạm
                            </button>
                          </div>
                          <div className="mt-2 overflow-x-auto">
                            <table className="min-w-full text-left text-xs">
                              <thead>
                                <tr className="border-b border-amber-200">
                                  <th className="py-1 pr-3">Mã</th>
                                  <th className="py-1 pr-3">Tài khoản</th>
                                  <th className="py-1">Mật khẩu tạm</th>
                                </tr>
                              </thead>
                              <tbody>
                                {importResult.oneTimeCredentials.map(
                                  (credential) => (
                                    <tr
                                      key={credential.studentCode}
                                      className="border-b border-amber-100"
                                    >
                                      <td className="py-1 pr-3 font-mono">
                                        {credential.studentCode}
                                      </td>
                                      <td className="py-1 pr-3 font-mono">
                                        {credential.username}
                                      </td>
                                      <td className="py-1 font-mono">
                                        {credential.temporaryPassword}
                                      </td>
                                    </tr>
                                  ),
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                      <p className="text-slate-600">
                        Đã có trong lớp:{' '}
                        {importResult.alreadyEnrolledCodes.length}
                      </p>
                      {importResult.unknownCodes.length > 0 && (
                        <p className="text-amber-800">
                          Không tìm thấy mã:{' '}
                          {importResult.unknownCodes.join(', ')}
                        </p>
                      )}
                      {importResult.missingAccountDataCodes.length > 0 && (
                        <p className="text-amber-800">
                          Thiếu họ tên để tạo tài khoản:{' '}
                          {importResult.missingAccountDataCodes.join(', ')}
                        </p>
                      )}
                      {importResult.usernameConflictCodes.length > 0 && (
                        <p className="text-rose-800">
                          User đã được tài khoản khác sử dụng hoặc trùng trong
                          file: {importResult.usernameConflictCodes.join(', ')}
                        </p>
                      )}
                      {importResult.conflictingCodes.length > 0 && (
                        <p className="text-rose-800">
                          Mã đang thuộc tài khoản không phải sinh viên:{' '}
                          {importResult.conflictingCodes.join(', ')}
                        </p>
                      )}
                      {importResult.duplicateCodes.length > 0 && (
                        <p className="text-amber-800">
                          Mã trùng trong file:{' '}
                          {importResult.duplicateCodes.join(', ')}
                        </p>
                      )}
                      {importResult.capacityExceededCodes.length > 0 && (
                        <p className="text-rose-800">
                          Vượt sức chứa:{' '}
                          {importResult.capacityExceededCodes.join(', ')}
                        </p>
                      )}
                      {importResult.errors.length > 0 && (
                        <div className="rounded-md border border-rose-200 bg-rose-50 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-rose-900">
                              {importResult.errors.length} dòng cần xử lý
                            </p>
                            <button
                              type="button"
                              onClick={downloadRosterErrors}
                              className="rounded border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800"
                            >
                              Tải file lỗi (.csv)
                            </button>
                          </div>
                          <ul className="mt-2 space-y-1">
                            {importResult.errors.map((error, index) => (
                              <li key={`${error.row}-${error.code}-${index}`}>
                                Dòng {error.row} · {error.code}: {error.reason}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
                </div>
              )}

              {selectedSection &&
                isAdmin &&
                activeSectionTab === 'lecturers' && (
                  <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900">
                          Phân công giảng viên
                        </h2>
                        <p className="mt-1 text-sm text-slate-500">
                          Chọn một hoặc nhiều giảng viên phụ trách lớp{' '}
                          <span className="font-semibold text-slate-700">
                            {selectedSection.code}
                          </span>
                          . Dùng nút “Đặt làm chính” để chọn giảng viên chính.
                        </p>
                      </div>
                      <span className="rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800">
                        {lecturerDraftIds.length} đã chọn
                      </span>
                    </div>

                    <form
                      onSubmit={(event) =>
                        void saveLecturerAssignments(event)
                      }
                      className="space-y-4"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="relative min-w-[240px] flex-1">
                          <span className="sr-only">
                            Tìm giảng viên theo tên hoặc mã
                          </span>
                          <MdSearch
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
                          />
                          <input
                            type="search"
                            value={lecturerSearch}
                            onChange={(event) =>
                              setLecturerSearch(event.target.value)
                            }
                            placeholder="Tìm tên hoặc mã giảng viên..."
                            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setLecturerDraftIds([])}
                          disabled={lecturerDraftIds.length === 0}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Bỏ chọn tất cả
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setLecturerDraftIds(assignedLecturerIds)
                          }
                          disabled={!hasLecturerAssignmentChanges}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Hủy thay đổi
                        </button>
                      </div>

                      {filteredLecturers.length > 0 ? (
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {filteredLecturers.map((lecturer) => (
                            <div
                              key={lecturer.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 transition hover:border-emerald-300 hover:bg-emerald-50/50"
                            >
                              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                                <input
                                  type="checkbox"
                                  checked={lecturerDraftIds.includes(
                                    lecturer.id,
                                  )}
                                  onChange={(event) => {
                                    const checked =
                                      event.currentTarget.checked;
                                    setLecturerDraftIds((current) =>
                                      checked
                                        ? [...current, lecturer.id]
                                        : current.filter(
                                            (id) => id !== lecturer.id,
                                          ),
                                    );
                                  }}
                                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                                />
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-semibold text-slate-900">
                                    {lecturer.fullname}
                                  </span>
                                  <span className="mt-0.5 block font-mono text-xs text-slate-500">
                                    {lecturer.code}
                                  </span>
                                </span>
                              </label>
                              {lecturerDraftIds.includes(lecturer.id) &&
                                (lecturerDraftIds[0] === lecturer.id ? (
                                  <span className="shrink-0 rounded-full bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800">
                                    Giảng viên chính
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLecturerDraftIds((current) => [
                                        lecturer.id,
                                        ...current.filter(
                                          (id) => id !== lecturer.id,
                                        ),
                                      ])
                                    }
                                    className="shrink-0 rounded-md border border-blue-200 px-2 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                                  >
                                    Đặt làm chính
                                  </button>
                                ))}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                          {creationOptions.lecturers.length
                            ? 'Không tìm thấy giảng viên phù hợp.'
                            : 'Chưa có tài khoản giảng viên để phân công.'}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                        <p className="text-sm text-slate-600">
                          Thay đổi chỉ được áp dụng sau khi lưu.
                        </p>
                        <button
                          type="submit"
                          disabled={
                            !hasLecturerAssignmentChanges ||
                            isSavingLecturers
                          }
                          className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isSavingLecturers
                            ? 'Đang lưu...'
                            : 'Lưu phân công'}
                        </button>
                      </div>
                    </form>
                  </section>
                )}

              {selectedSection && activeSectionTab === 'roster' && <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                      04
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Danh sách sinh viên
                      </h2>
                      <p className="text-sm text-slate-500">
                        Sinh viên đã được ghi danh trong lớp học phần.
                      </p>
                    </div>
                  </div>
                </div>
                {roster?.section.id === selectedSection.id &&
                  (roster.section.lecturers.length > 0 || roster.section.lecturer) && (
                    <div className="border-b border-slate-200 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm text-slate-700">
                        <span className="font-semibold">Giảng viên phụ trách:</span>
                        {(roster.section.lecturers.length
                          ? roster.section.lecturers
                          : [roster.section.lecturer!]
                        ).map((lecturer, index) => (
                          <span key={lecturer.id}>
                            {index > 0 && <span className="mx-1 text-slate-400">·</span>}
                            <strong>{lecturer.fullname}</strong> · Mã GV: {lecturer.code}
                            {lecturer.homeroomClass && ` · Chủ nhiệm: ${lecturer.homeroomClass}`}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                {roster && !isLoadingRoster && (
                  <div className="grid gap-3 border-b border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <p className="text-sm font-medium text-slate-500">
                        Đã ghi danh
                      </p>
                      <p className="mt-1 text-xl font-semibold text-slate-900">
                        {roster.students.length}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-medium text-slate-500">Sức chứa lớp</p>
                        <button
                          type="button"
                          onClick={() => {
                            setCapacityDraft(String(roster.section.capacity ?? MAX_SECTION_CAPACITY));
                            setIsCapacityEditorOpen(true);
                          }}
                          className="text-xs font-semibold text-emerald-700 hover:underline"
                        >
                          Sửa
                        </button>
                      </div>
                      <p className="mt-1 text-xl font-semibold text-slate-900">
                        {(roster.section.capacity ?? MAX_SECTION_CAPACITY).toLocaleString('vi-VN')}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <p className="text-sm font-medium text-slate-500">
                        Còn chỗ
                      </p>
                      <p className="mt-1 text-xl font-semibold text-blue-700">
                        {Math.max(
                          (roster.section.capacity ?? MAX_SECTION_CAPACITY) -
                            roster.students.length,
                          0,
                        )}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500 sm:col-span-3">
                      Chỗ còn lại được tính theo sức chứa lớp, không phải số
                      sinh viên đủ điều kiện chưa ghi danh.
                    </p>
                  </div>
                )}
                {!isLoadingRoster && !!roster?.students.length && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                    <label className="w-full max-w-md">
                      <span className="sr-only">Tìm kiếm sinh viên</span>
                      <input
                        type="search"
                        value={studentSearch}
                        onChange={(event) => {
                          setStudentSearch(event.target.value);
                          setStudentPage(1);
                        }}
                        placeholder="Tìm theo mã, họ tên, email hoặc lớp…"
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <p className="text-sm text-slate-500">
                      {filteredStudents.length} / {roster.students.length} sinh
                      viên
                    </p>
                  </div>
                )}
                {isLoadingRoster ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Đang tải danh sách…
                  </p>
                ) : !roster?.students.length ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Lớp chưa có sinh viên. Nhập danh sách ở khu vực phía trên.
                  </p>
                ) : filteredStudents.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Không tìm thấy sinh viên phù hợp với từ khóa.
                  </p>
                ) : (
                  <>
                    <div className="divide-y divide-slate-100 md:hidden">
                      {visibleStudents.map((student) => (
                        <article
                          key={student.id}
                          className="space-y-1.5 px-5 py-4 text-sm transition hover:bg-blue-50/50"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <span className="font-mono text-xs text-slate-500">
                              {student.code}
                            </span>
                            <span className="font-medium text-slate-900">
                              {formatDateOfBirth(student.dateOfBirth) || '—'}
                            </span>
                          </div>
                          <p className="font-medium">{student.fullname}</p>
                          <p className="text-xs text-slate-500">
                            {[student.gender, student.cohort, student.email]
                              .filter(Boolean)
                              .join(' · ') || 'Chưa có thông tin bổ sung'}
                          </p>
                          <div className="flex gap-2 pt-1">
                            <button type="button" onClick={() => { setEditingStudent(student); setStudentDraft({ ...student }); }} className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold">Sửa</button>
                            <button type="button" disabled={removingStudentId === student.id} onClick={() => void removeStudent(student)} className="rounded border border-rose-300 px-2.5 py-1 text-xs font-semibold text-rose-700 disabled:opacity-50">
                              {removingStudentId === student.id ? 'Đang gỡ…' : 'Gỡ khỏi lớp'}
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                    <div className="hidden max-h-[560px] overflow-auto md:block">
                      <table className="min-w-[1050px] w-full text-left text-sm">
                        <thead className="sticky top-0 bg-blue-50 text-xs uppercase tracking-wide text-slate-600">
                          <tr>
                            <th className="whitespace-nowrap px-5 py-3.5">
                              Mã sinh viên
                            </th>
                            <th className="px-5 py-3.5">Họ và tên</th>
                            <th className="whitespace-nowrap px-5 py-3.5">
                              Ngày sinh
                            </th>
                            <th className="whitespace-nowrap px-5 py-3.5">
                              Giới tính
                            </th>
                            <th className="whitespace-nowrap px-5 py-3.5">
                              Niên khóa
                            </th>
                            <th className="whitespace-nowrap px-5 py-3.5">
                              Lớp sinh hoạt
                            </th>
                            <th className="whitespace-nowrap px-5 py-3.5">
                              Hình thức đào tạo
                            </th>
                            <th className="px-5 py-3.5">Email</th>
                            <th className="px-5 py-3.5">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {visibleStudents.map((student) => (
                            <tr
                              key={student.id}
                              className="transition-colors hover:bg-blue-50/60"
                            >
                              <td className="whitespace-nowrap px-5 py-4 font-mono text-sm">
                                {student.code}
                              </td>
                              <td className="px-5 py-4 font-medium">
                                {student.fullname}
                              </td>
                              <td className="whitespace-nowrap px-5 py-4">
                                {formatDateOfBirth(student.dateOfBirth) || '—'}
                              </td>
                              <td className="whitespace-nowrap px-5 py-4">
                                {student.gender || '—'}
                              </td>
                              <td className="whitespace-nowrap px-5 py-4">
                                {student.academicYear || '—'}
                              </td>
                              <td className="px-5 py-4">
                                {student.cohort || '—'}
                              </td>
                              <td className="whitespace-nowrap px-5 py-4">
                                {student.studyMode || '—'}
                              </td>
                              <td className="px-5 py-4 text-slate-500">
                                {student.email || '—'}
                              </td>
                              <td className="whitespace-nowrap px-5 py-4">
                                <div className="flex gap-2">
                                  <button type="button" onClick={() => { setEditingStudent(student); setStudentDraft({ ...student }); }} className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50">Sửa</button>
                                  <button type="button" disabled={removingStudentId === student.id} onClick={() => void removeStudent(student)} className="rounded border border-rose-300 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                                    {removingStudentId === student.id ? 'Đang gỡ…' : 'Gỡ khỏi lớp'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3">
                      <p className="text-sm text-slate-500">
                        Hiển thị{' '}
                        {(currentStudentPage - 1) * STUDENTS_PER_PAGE + 1}–
                        {Math.min(
                          currentStudentPage * STUDENTS_PER_PAGE,
                          filteredStudents.length,
                        )}{' '}
                        / {filteredStudents.length}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setStudentPage((page) =>
                              Math.max(
                                Math.min(page, totalStudentPages) - 1,
                                1,
                              ),
                            )
                          }
                          disabled={currentStudentPage <= 1}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Trước
                        </button>
                        <span className="min-w-20 text-center text-sm text-slate-600">
                          Trang {currentStudentPage} / {totalStudentPages}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setStudentPage((page) =>
                              Math.min(
                                Math.min(page, totalStudentPages) + 1,
                                totalStudentPages,
                              ),
                            )
                          }
                          disabled={currentStudentPage >= totalStudentPages}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Tiếp
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>}
            </section>
          </div>
        )}
        {isCapacityEditorOpen && roster && (
          <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4">
            <form onSubmit={(event) => void saveCapacity(event)} className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl">
              <h2 className="text-lg font-semibold">Sửa sức chứa lớp</h2>
              <p className="mt-1 text-sm text-slate-600">
                Không thể đặt thấp hơn {roster.students.length} sinh viên đã ghi danh. Tối đa {MAX_SECTION_CAPACITY.toLocaleString('vi-VN')}.
              </p>
              <label className="mt-4 block text-sm font-medium">
                Sức chứa
                <input
                  type="number"
                  required
                  min={Math.max(roster.students.length, 1)}
                  max={MAX_SECTION_CAPACITY}
                  value={capacityDraft}
                  onChange={(event) => setCapacityDraft(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setIsCapacityEditorOpen(false)} disabled={isUpdatingCapacity} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Hủy</button>
                <button type="submit" disabled={isUpdatingCapacity} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {isUpdatingCapacity ? 'Đang lưu…' : 'Lưu sức chứa'}
                </button>
              </div>
            </form>
          </div>
        )}
        {editingStudent && studentDraft && (
          <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/50 p-4">
            <form onSubmit={(event) => void saveStudentProfile(event)} className="my-auto w-full max-w-xl rounded-xl bg-white p-5 shadow-2xl">
              <h2 className="text-lg font-semibold">Sửa hồ sơ sinh viên</h2>
              <p className="mt-1 text-sm text-slate-600">{editingStudent.fullname} · {editingStudent.code}</p>
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Các thay đổi cập nhật hồ sơ User toàn hệ thống, không chỉ lớp học phần này.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium sm:col-span-2">
                  Họ và tên
                  <input required minLength={2} maxLength={150} value={studentDraft.fullname} onChange={(event) => setStudentDraft((current) => current ? { ...current, fullname: event.target.value } : current)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="text-sm font-medium">
                  Ngày sinh
                  <input type="date" value={studentDraft.dateOfBirth ?? ''} onChange={(event) => setStudentDraft((current) => current ? { ...current, dateOfBirth: event.target.value || null } : current)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="text-sm font-medium">
                  Giới tính
                  <input maxLength={30} value={studentDraft.gender ?? ''} onChange={(event) => setStudentDraft((current) => current ? { ...current, gender: event.target.value || null } : current)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="text-sm font-medium">
                  Lớp sinh hoạt
                  <input maxLength={50} value={studentDraft.cohort ?? ''} onChange={(event) => setStudentDraft((current) => current ? { ...current, cohort: event.target.value || null } : current)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="text-sm font-medium">
                  Email
                  <input type="email" maxLength={254} value={studentDraft.email ?? ''} onChange={(event) => setStudentDraft((current) => current ? { ...current, email: event.target.value || null } : current)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => { setEditingStudent(null); setStudentDraft(null); }} disabled={isSavingStudent} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Hủy</button>
                <button type="submit" disabled={isSavingStudent} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {isSavingStudent ? 'Đang lưu…' : 'Lưu hồ sơ'}
                </button>
              </div>
            </form>
          </div>
        )}
        </div>
      </main>
    </div>
  );
};

export default CourseSectionsPage;
