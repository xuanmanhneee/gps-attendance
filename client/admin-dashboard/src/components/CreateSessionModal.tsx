import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { IoClose } from 'react-icons/io5';
import {
  MdAccessTime,
  MdOutlineTitle,
  MdSchool,
} from 'react-icons/md';
import { toast } from 'react-toastify';
import type { CreateAttendanceSessionRequest } from '@gps-attendance/shared';
import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { courseSectionsApi } from '../api/course-sections.api';
import { CohortSelector } from './sessions/CohortSelector';
import type {
  LecturerGpsEvidence,
  SectionRoster,
  TeachingSectionOption,
} from '../api/attendance-sessions.api';
import {
  CLASS_SHIFT_PRESETS,
  type ClassShiftPreset,
} from '../utils/attendance-sessions/class-periods';
import {
  toVietnamDateTimeInput,
  toVietnamIsoString,
} from '../utils/attendance-sessions/session-form';

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const findPresetById = (id: string): ClassShiftPreset | undefined =>
  CLASS_SHIFT_PRESETS.find((item) => item.id === id);

export type CreateSessionFormData = CreateAttendanceSessionRequest;

interface CreateSessionFormValues {
  title: string;
  courseSectionId: number;
  timetableSlotId: number;
  openDate: string;
  openTime: string;
  closeDate: string;
  closeTime: string;
  bleVerificationMode: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  bleRssiThreshold: number;
}

interface CreateSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCourseSectionId?: number;
  onSubmitSuccess?: (
    data: CreateSessionFormData,
    lecturerGps?: LecturerGpsEvidence,
  ) => Promise<void> | void;
}

// Dùng múi giờ Việt Nam (UTC+7) nhất quán với backend và màn hình chi tiết.
const formatDateTimeLocal = (date: Date): string =>
  toVietnamDateTimeInput(date);

const shiftDate = (dateValue: string, days: number): string => {
  const date = new Date(`${dateValue}T12:00:00+07:00`);
  date.setDate(date.getDate() + days);
  return formatDateTimeLocal(date).split('T')[0];
};

const getDateWeekday = (dateValue: string): number => {
  const day = new Date(`${dateValue}T12:00:00+07:00`).getDay();
  return day === 0 ? 7 : day;
};

const getWeekdayLabel = (dayOfWeek: number): string =>
  dayOfWeek === 7 ? 'Chủ nhật' : `Thứ ${dayOfWeek + 1}`;

export const CreateSessionModal = ({
  isOpen,
  onClose,
  initialCourseSectionId,
  onSubmitSuccess,
}: CreateSessionModalProps) => {
  const [sections, setSections] = useState<TeachingSectionOption[]>([]);
  const [sectionRoster, setSectionRoster] = useState<SectionRoster | null>(null);
  const [selectedCohorts, setSelectedCohorts] = useState<string[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [isLoadingSections, setIsLoadingSections] = useState(false);
  const now = new Date();
  const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  const {
    register,
    handleSubmit,
    setValue,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<CreateSessionFormValues>({
    defaultValues: {
      title: '',
      courseSectionId: 0,
      timetableSlotId: 0,
      openDate: formatDateTimeLocal(now).split('T')[0],
      openTime: formatDateTimeLocal(now).split('T')[1],
      closeDate: formatDateTimeLocal(twoHoursLater).split('T')[0],
      closeTime: formatDateTimeLocal(twoHoursLater).split('T')[1],
      bleVerificationMode: 'OPTIONAL',
      bleRssiThreshold: -75,
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setIsLoadingSections(true);
    attendanceSessionsApi
      .getTeachingSections()
      .then((data) => {
        if (!active) return;
        setSections(data);
        if (
          initialCourseSectionId &&
          data.some(({ id }) => id === initialCourseSectionId)
        ) {
          setValue('courseSectionId', initialCourseSectionId);
        }
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Không tải được danh sách lớp học phần');
      })
      .finally(() => {
        if (active) setIsLoadingSections(false);
      });
    return () => {
      active = false;
    };
  }, [initialCourseSectionId, isOpen, setValue]);

  const courseSectionId = useWatch({
    control,
    name: 'courseSectionId',
  });
  const timetableSlotId = useWatch({ control, name: 'timetableSlotId' });
  const openDate = useWatch({ control, name: 'openDate' });
  const closeDate = useWatch({ control, name: 'closeDate' });
  const bleVerificationMode = useWatch({
    control,
    name: 'bleVerificationMode',
  });
  const selectedSection = sections.find((section) => section.id === courseSectionId);
  const selectedSlot = selectedSection?.timetable.find(
    (slot) => slot.id === timetableSlotId,
  );
  const selectedPreset = selectedPresetId
    ? findPresetById(selectedPresetId) ?? null
    : null;
  const hasSelectedSlotOrPreset = timetableSlotId > 0 || Boolean(selectedPreset);
  const selectedRoom = selectedSlot?.room ?? selectedSection?.room;
  const selectedBuilding = selectedRoom?.building;
  const selectedFloorMatch = selectedRoom?.floor
    ?.trim()
    .match(/^(?:tầng\s*|floor\s*)?(-?\d+)$/i);
  const selectedFloorValue = selectedFloorMatch
    ? Number(selectedFloorMatch[1])
    : Number.NaN;
  const selectedFloorSupportsBle =
    Number.isInteger(selectedFloorValue) &&
    selectedFloorValue >= -5 &&
    selectedFloorValue <= 120;
  const isSelectedLocationReady =
    selectedRoom?.status === 'ACTIVE' &&
    selectedBuilding?.type === 'BUILDING' &&
    selectedBuilding.status === 'ACTIVE' &&
    selectedBuilding.verified &&
    selectedBuilding.geofenceRadius !== null &&
    selectedBuilding.gpsAccuracyThreshold !== null;

  useEffect(() => {
    if (!isOpen || !courseSectionId || courseSectionId <= 0) {
      setSectionRoster(null);
      setRosterError(null);
      setIsLoadingRoster(false);
      return;
    }

    let active = true;
    setSectionRoster(null);
    setRosterError(null);
    setIsLoadingRoster(true);
    attendanceSessionsApi
      .getSectionRoster(courseSectionId)
      .then((data) => {
        if (active) setSectionRoster(data);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setRosterError(error instanceof Error ? error.message : 'Không tải được danh sách sinh viên.');
      })
      .finally(() => {
        if (active) setIsLoadingRoster(false);
      });

    return () => {
      active = false;
    };
  }, [courseSectionId, isOpen]);

  if (!isOpen) return null;

  const handleFormSubmit = async (values: CreateSessionFormValues) => {
    try {
      const openAtIso = toVietnamIsoString(values.openDate, values.openTime);
      const closeAtIso = toVietnamIsoString(values.openDate, values.closeTime);
      const openDateObj = new Date(openAtIso);
      const closeDateObj = new Date(closeAtIso);

      if (
        !openAtIso ||
        !closeAtIso ||
        closeDateObj <= openDateObj
      ) {
        toast.error('Thời gian kết thúc phải sau thời gian bắt đầu');
        return;
      }
      if (!selectedSection || values.courseSectionId <= 0) {
        toast.error('Vui lòng chọn lớp học phần');
        return;
      }
      if (selectedSection.activeEnrollmentCount === 0 && selectedCohorts.length === 0) {
        toast.error('Lớp chưa có sinh viên ghi danh active; hãy nhờ quản trị viên nhập roster.');
        return;
      }
      if (!hasSelectedSlotOrPreset) {
        toast.error('Vui lòng chọn ca học trong thời khóa biểu');
        return;
      }
      if (!isSelectedLocationReady) {
        toast.error('Phòng học chưa liên kết với Building đã hiệu chuẩn GPS');
        return;
      }
      if (
        values.bleVerificationMode === 'REQUIRED' &&
        !selectedFloorSupportsBle
      ) {
        toast.error('Chế độ BLE bắt buộc cần cấu hình tầng từ -5 đến 120 dạng số.');
        return;
      }

      let resolvedSlotId = values.timetableSlotId;
      if (resolvedSlotId <= 0 && selectedPreset) {
        const startMinute = toMinutes(selectedPreset.startTime);
        const endMinute = toMinutes(selectedPreset.endTime);
        const weekday = values.openDate ? getDateWeekday(values.openDate) : null;
        const matched = selectedSection.timetable.find(
          (slot) =>
            slot.startMinute === startMinute &&
            slot.endMinute === endMinute &&
            (slot.scheduledDate === values.openDate ||
              (!slot.scheduledDate && weekday !== null && slot.dayOfWeek === weekday)),
        );
        if (matched) {
          resolvedSlotId = matched.id;
        } else {
          const createdSlot = await courseSectionsApi.createTimetableSlot(
            selectedSection.id,
            {
              scheduledDate: values.openDate,
              startMinute,
              endMinute,
              ...(selectedRoom?.id ? { roomId: selectedRoom.id } : {}),
            },
          );
          resolvedSlotId = createdSlot.id;
        }
      }

      const data: CreateSessionFormData = {
        title: values.title,
        openAt: openAtIso,
        closeAt: closeAtIso,
        bleVerificationMode: values.bleVerificationMode,
        bleRssiThreshold: values.bleRssiThreshold,
        courseSectionId: selectedSection.id,
        ...(selectedCohorts.length > 0
          ? {
              participantCriteria: {
                cohortFilter: { include: selectedCohorts, exclude: [] },
              },
            }
          : {}),
        ...(resolvedSlotId > 0 ? { timetableSlotId: resolvedSlotId } : {}),
      };

      const lecturerGps = await new Promise<LecturerGpsEvidence | undefined>(
        (resolve) => {
          if (!navigator.geolocation) {
            resolve(undefined);
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (position) =>
              resolve({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: position.coords.accuracy,
                timestamp: new Date(position.timestamp).toISOString(),
              }),
            () => resolve(undefined),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 },
          );
        },
      );
      if (!lecturerGps) {
        toast.info('Không lấy được GPS giảng viên; session vẫn dùng tọa độ cố định của Building.');
      }
      if (onSubmitSuccess) {
        await onSubmitSuccess(data, lecturerGps);
      }
      toast.success('Tạo phiên điểm danh thành công!');
      reset();
      setSelectedCohorts([]);
      onClose();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Có lỗi xảy ra khi tạo phiên');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden border border-gray-100 animate-in fade-in zoom-in duration-200">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-50/50">
          <div>
            <h2 className="text-lg font-bold text-gray-900">
              Tạo phiên điểm danh mới
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Cấu hình phạm vi GPS, thời gian và sinh viên áp dụng
            </p>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
          >
            <IoClose className="text-xl" />
          </button>
        </div>

        {/* Modal Body */}
        <form
          onSubmit={handleSubmit(handleFormSubmit)}
          className="p-6 space-y-5 max-h-[80vh] overflow-y-auto"
        >
          {/* Section 1: Tên phiên */}
          <div>
            <label className="flex items-center gap-1.5 text-sm font-semibold text-gray-700 mb-1.5">
              <MdOutlineTitle className="text-blue-600 text-sm" />
              Tên phiên điểm danh / Môn học{' '}
              <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              placeholder="VD: Lập trình Web - Tiết 1,2 (Thứ 2)"
              {...register('title', {
                required: 'Vui lòng nhập tên phiên điểm danh',
              })}
              className="w-full px-3.5 py-2 text-base border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
            {errors.title && (
              <p className="text-red-500 text-xs mt-1">
                {errors.title.message}
              </p>
            )}
          </div>

          {/* Section 2: Lớp học phần → lịch → phòng → tòa */}
          <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <label className="flex items-center gap-1.5 text-sm font-semibold text-gray-700">
              <MdSchool className="text-blue-600 text-sm" />
              Lớp học phần <span className="text-red-500">*</span>
            </label>
            <select
              {...register('courseSectionId', {
                required: 'Vui lòng chọn lớp học phần',
                min: { value: 1, message: 'Vui lòng chọn lớp học phần' },
                valueAsNumber: true,
              })}
              onChange={(event) => {
                setValue('courseSectionId', Number(event.target.value));
                setValue('timetableSlotId', 0);
                setSelectedPresetId(null);
              }}
              disabled={isLoadingSections || sections.length === 0}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              <option value={0}>
                {isLoadingSections ? 'Đang tải lớp học phần…' : 'Chọn lớp học phần'}
              </option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.course.code} — {section.course.name} ({section.code}) · {section.term.name}
                </option>
              ))}
            </select>
            {errors.courseSectionId && (
              <p className="text-xs text-red-600">{errors.courseSectionId.message}</p>
            )}
            {!isLoadingSections && sections.length === 0 && (
              <p className="text-xs text-amber-800">
                Chưa có lớp học phần được phân công. Quản trị viên cần tạo lớp, phân công giảng viên, nhập danh sách sinh viên và khai báo thời khóa biểu trước khi tạo phiên.
                {' '}
                <Link to="/course-sections" className="font-semibold underline underline-offset-2">
                  Mở trang quản lý lớp học phần
                </Link>
              </p>
            )}

            {selectedSection && (
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">
                  Ca học trong thời khóa biểu <span className="text-red-500">*</span>
                </label>
                <select
                  value={
                    selectedPresetId
                      ? `preset:${selectedPresetId}`
                      : timetableSlotId > 0
                        ? String(timetableSlotId)
                        : ''
                  }
                  onChange={(event) => {
                    const raw = event.target.value;
                    if (!raw) {
                      setValue('timetableSlotId', 0);
                      setSelectedPresetId(null);
                      return;
                    }
                    if (raw.startsWith('preset:')) {
                      const presetId = raw.slice('preset:'.length);
                      const preset = findPresetById(presetId);
                      setValue('timetableSlotId', 0);
                      setSelectedPresetId(preset ? preset.id : null);
                      if (preset) {
                        if (openDate) {
                          setValue('closeDate', openDate);
                        }
                        setValue('openTime', preset.startTime);
                        setValue('closeTime', preset.endTime);
                      }
                      return;
                    }
                    const slotId = Number(raw);
                    setSelectedPresetId(null);
                    setValue('timetableSlotId', slotId);
                    const slot = selectedSection.timetable.find((item) => item.id === slotId);
                    if (!slot || !openDate || !closeDate) return;

                    if (slot.scheduledDate) {
                      setValue('openDate', slot.scheduledDate);
                      setValue('closeDate', slot.scheduledDate);
                      return;
                    }
                    const weekdayOffset =
                      (slot.dayOfWeek - getDateWeekday(openDate) + 7) % 7;
                    if (weekdayOffset > 0) {
                      setValue('openDate', shiftDate(openDate, weekdayOffset));
                      setValue('closeDate', shiftDate(closeDate, weekdayOffset));
                    }
                  }}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Chọn ca học</option>
                  <optgroup label="Khung tiết học chuẩn (mặc định · linh động ngày)">
                    {CLASS_SHIFT_PRESETS.map((preset) => (
                      <option key={preset.id} value={`preset:${preset.id}`}>
                        {preset.shortLabel} · {preset.label} ({preset.startTime}–{preset.endTime})
                      </option>
                    ))}
                  </optgroup>
                  {selectedSection.timetable.length > 0 && (
                    <optgroup label="Ca học / sự kiện đã lưu của lớp">
                      {selectedSection.timetable.map((slot) => (
                        <option key={slot.id} value={String(slot.id)}>
                          {slot.scheduledDate
                            ? `${slot.scheduledDate} · `
                            : `${getWeekdayLabel(slot.dayOfWeek)} hằng tuần · `}
                          {Math.floor(slot.startMinute / 60).toString().padStart(2, '0')}:{(slot.startMinute % 60).toString().padStart(2, '0')}–{Math.floor(slot.endMinute / 60).toString().padStart(2, '0')}:{(slot.endMinute % 60).toString().padStart(2, '0')}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {selectedPreset && (
                  <p className="mt-1.5 text-xs text-emerald-700">
                    Đang dùng khung giờ chuẩn <strong>{selectedPreset.label} ({selectedPreset.startTime}–{selectedPreset.endTime})</strong> — chỉ cần chỉnh ngày học bên dưới.
                  </p>
                )}
                {errors.timetableSlotId && !hasSelectedSlotOrPreset && (
                  <p className="text-xs text-red-600">{errors.timetableSlotId.message}</p>
                )}
                {selectedSlot && selectedSlot.scheduledDate && openDate !== selectedSlot.scheduledDate && (
                  <p className="mt-2 text-xs font-medium text-amber-800">
                    Ngày bắt đầu cần là {selectedSlot.scheduledDate} theo buổi học đã chọn.
                  </p>
                )}
                {selectedSlot && !selectedSlot.scheduledDate && openDate && getDateWeekday(openDate) !== selectedSlot.dayOfWeek && (
                  <p className="mt-2 text-xs font-medium text-amber-800">
                    Ngày bắt đầu cần rơi vào {getWeekdayLabel(selectedSlot.dayOfWeek)} theo ca đã chọn.
                  </p>
                )}
              </div>
            )}

            {selectedSection && (
              <div className="rounded-lg border border-white bg-white p-3 text-sm">
                <p className="font-semibold text-gray-800">
                  {selectedRoom ? `${selectedRoom.code} — ${selectedRoom.name}` : 'Chưa gán phòng học'}
                  {selectedRoom?.floor ? ` · Tầng ${selectedRoom.floor}` : ''}
                </p>
                <p className="mt-1 text-xs text-gray-600">
                  {selectedSection.activeEnrollmentCount} sinh viên đang active
                </p>
                <div className="mt-2 border-t border-gray-100 pt-2">
                  <p className="mb-1 text-xs font-semibold text-gray-700">
                    {selectedCohorts.length > 0
                      ? 'Roster lớp học phần (đang bị thay thế bởi lớp hành chính đã chọn)'
                      : 'Danh sách sinh viên sẽ được thêm vào phiên'}
                  </p>
                  {isLoadingRoster ? (
                    <p className="text-xs text-gray-500">Đang tải roster…</p>
                  ) : rosterError ? (
                    <p role="alert" className="text-xs text-red-700">{rosterError}</p>
                  ) : sectionRoster?.students.length ? (
                    <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
                      {sectionRoster.students.map((student) => (
                        <div key={student.id} className="flex items-center justify-between gap-3 text-xs">
                          <span className="truncate text-gray-700">{student.fullname}</span>
                          <span className="shrink-0 font-mono text-gray-500">{student.code}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-amber-700">Lớp chưa có sinh viên active; cần ghi danh roster trước khi tạo phiên.</p>
                  )}
                  <p className="mt-2 text-[11px] text-gray-500">Backend sẽ chụp lại toàn bộ enrollment active tại thời điểm tạo phiên.</p>
                </div>
                {selectedBuilding ? (
                  <p className="mt-1 text-xs text-gray-600">
                    {selectedBuilding.code} — {selectedBuilding.name} · {selectedBuilding.type}
                    {' · '}{selectedBuilding.verified ? 'Đã xác minh' : 'Chưa xác minh'}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-amber-800">Phòng chưa liên kết với Building trong Location Registry.</p>
                )}
                {selectedBuilding?.verified && (
                  <p className="mt-1 font-mono text-[11px] text-gray-500">
                    Tâm cố định: {selectedBuilding.latitude}, {selectedBuilding.longitude}
                  </p>
                )}
                {selectedSection.activeEnrollmentCount === 0 &&
                  selectedCohorts.length === 0 && (
                  <p className="mt-2 text-xs font-medium text-amber-800">
                    Chưa có sinh viên active; cần ghi danh roster trước khi tạo phiên.
                  </p>
                )}
                {selectedSection.timetable.length === 0 && (
                  <p className="mt-2 text-xs font-medium text-amber-800">
                    Chưa có thời khóa biểu; quản trị viên cần khai báo ca học trên trang quản lý lớp học phần.
                  </p>
                )}
                {!isSelectedLocationReady && (
                  <div className="mt-2 rounded-md bg-red-50 p-2 text-xs text-red-800">
                    <p className="font-medium">
                      Chưa thể tạo phiên: phòng và Building phải ACTIVE; Building phải là BUILDING, đã xác minh tọa độ và có Radius/Accuracy sau field test.
                    </p>
                    <Link to="/locations" className="mt-1 inline-block font-semibold underline underline-offset-2">
                      Mở Location Registry để kiểm tra cấu hình
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4">
            <h3 className="text-sm font-semibold text-gray-800">
              Xác thực tầng bằng Bluetooth
            </h3>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-xs font-medium text-gray-600">
                Chế độ BLE
                <select
                  {...register('bleVerificationMode')}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="DISABLED">Tắt BLE</option>
                  <option value="OPTIONAL">Tùy chọn (GPS/QR dự phòng)</option>
                  <option value="REQUIRED">Bắt buộc, có QR dự phòng</option>
                </select>
              </label>
              <label className="text-xs font-medium text-gray-600">
                Ngưỡng RSSI (dBm)
                <input
                  type="number"
                  min={-100}
                  max={-30}
                  {...register('bleRssiThreshold', {
                    valueAsNumber: true,
                    min: -100,
                    max: -30,
                  })}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-gray-600">
              Mặc định -75 dBm; RSSI được lấy trung bình trong 4 giây. RSSI chỉ là tín hiệu gần đúng, không chứng minh tuyệt đối tầng. Khi BLE không đạt, lượt điểm danh được chuyển sang REVIEW/QR.
            </p>
            {bleVerificationMode === 'REQUIRED' &&
              !selectedFloorSupportsBle && (
                <p role="alert" className="mt-2 text-xs font-medium text-amber-800">
                  Phòng cần có số tầng dạng số (-5 đến 120) trước khi bật chế độ bắt buộc.
                </p>
              )}
          </div>

          <CohortSelector
            value={{ include: selectedCohorts, exclude: [] }}
            onChange={({ include }) => setSelectedCohorts(include)}
            allowExclude={false}
          />

          {/* Section 3: Thời gian */}
          <div className="rounded-xl border border-gray-200 bg-slate-50 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <MdAccessTime className="text-blue-600 text-sm" />
                <h3 className="text-sm font-semibold text-gray-700">
                  Thời gian điểm danh
                </h3>
              </div>
              <span className="text-[11px] text-gray-500">
                Độc lập với ca học — có thể chỉnh tùy ý
              </span>
            </div>

            <input type="hidden" {...register('closeDate')} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-green-800">
                Ngày
                <input
                  type="date"
                  {...register('openDate', {
                    required: 'Vui lòng chọn ngày diễn ra',
                    onChange: (event) => {
                      setValue('closeDate', event.target.value, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    },
                  })}
                  className="mt-1.5 w-full rounded-lg border border-green-200 bg-white px-2.5 py-2 text-base font-normal text-ink outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-100"
                />
              </label>

              <label className="text-xs font-semibold text-green-800">
                Giờ bắt đầu
                <input
                  type="time"
                  {...register('openTime', {
                    required: 'Vui lòng chọn giờ bắt đầu',
                  })}
                  className="mt-1.5 w-full rounded-lg border border-green-200 bg-white px-2.5 py-2 text-base font-normal text-ink outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-100"
                />
              </label>

              <label className="text-xs font-semibold text-green-800">
                Giờ kết thúc
                <input
                  type="time"
                  {...register('closeTime', {
                    required: 'Vui lòng chọn giờ kết thúc',
                  })}
                  className="mt-1.5 w-full rounded-lg border border-green-200 bg-white px-2.5 py-2 text-base font-normal text-ink outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-100"
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            {selectedCohorts.length > 0
              ? 'Sinh viên thuộc các lớp hành chính đã chọn sẽ thay thế roster của lớp học phần.'
              : 'Sinh viên tham gia được lấy từ enrollment active của lớp học phần.'}
            {' '}GPS giảng viên chỉ là bằng chứng phụ; tâm và bán kính session được snapshot từ Building.
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-base font-medium text-gray-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                isLoadingSections ||
                (isLoadingRoster && selectedCohorts.length === 0) ||
                (!!rosterError && selectedCohorts.length === 0) ||
                !selectedSection ||
                !isSelectedLocationReady ||
                (bleVerificationMode === 'REQUIRED' &&
                  !selectedFloorSupportsBle) ||
                (selectedSection.activeEnrollmentCount === 0 &&
                  selectedCohorts.length === 0) ||
                !hasSelectedSlotOrPreset
              }
              className="px-5 py-2 text-base font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Đang tạo...' : 'Tạo phiên điểm danh'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
