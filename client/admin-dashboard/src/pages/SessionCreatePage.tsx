import { useEffect, useState } from 'react';
import { useForm, useWatch, type FieldPath } from 'react-hook-form';
import {
  MdAccessTime,
  MdArrowBack,
  MdArrowForward,
  MdCheckCircle,
  MdClose,
  MdDomain,
  MdLocationOn,
  MdOutlineTitle,
} from 'react-icons/md';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';

import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import type { TeachingSectionOption } from '../api/attendance-sessions.api';
import { courseSectionsApi } from '../api/course-sections.api';
import { locationRegistryApi } from '../api/location-registry.api';
import { ClassPeriodPresetPicker } from '../components/sessions/ClassPeriodPresetPicker';
import { SessionLocationMap } from '../components/sessions/SessionLocationMap';
import { ParticipantCriteriaEditor } from '../components/sessions/ParticipantCriteriaEditor';

import {
  SessionStepIndicator,
  type SessionStep,
} from '../components/sessions/SessionStepIndicator';
import {
  logSessionError,
  resolveSessionErrorKey,
} from '../components/sessions/session-errors';
import {
  Panel,
  PanelBody,
  PanelFooter,
} from '../components/ui/Panel';
import { useTranslation } from '../hooks/useTranslation';
import { ROUTE_PATHS } from '../routes/paths';
import { isAttendanceSession } from '../types/attendance-session';
import {
  CLASS_SHIFT_PRESETS,
  DEFAULT_CLASS_PERIOD_END,
  DEFAULT_CLASS_PERIOD_START,
  type ClassShiftPreset,
} from '../utils/attendance-sessions/class-periods';

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const findPresetById = (id: string): ClassShiftPreset | undefined =>
  CLASS_SHIFT_PRESETS.find((item) => item.id === id);
import {
  buildCreateSessionRequest,
  combineLocalDateTime,
  createDefaultSessionFormValues,
  isCloseAfterOpen,
  LATITUDE_MAX,
  LATITUDE_MIN,
  LONGITUDE_MAX,
  LONGITUDE_MIN,
  parseParticipantCodes,
  RADIUS_MIN,
  type SessionFormValues,
} from '../utils/attendance-sessions/session-form';

const DETAILS_STEP_INDEX = 0;
const PARTICIPANTS_STEP_INDEX = 1;

const DETAILS_STEP_FIELDS: FieldPath<SessionFormValues>[] = [
  'title',
  'latitude',
  'longitude',
  'radius',
  'openDate',
  'openTime',
  'closeDate',
  'closeTime',
  'bleRssiThreshold',
];

const INPUT_CLASS =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-ink placeholder:text-muted-soft focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-accent-soft';

const weekdayForDate = (date: string): number => {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  return weekday === 0 ? 7 : weekday;
};

const nextDateForWeekday = (date: string, weekday: number): string => {
  const result = new Date(`${date}T12:00:00`);
  const delta = (weekday - weekdayForDate(date) + 7) % 7;
  result.setDate(result.getDate() + delta);
  return `${result.getFullYear()}-${String(result.getMonth() + 1).padStart(2, '0')}-${String(result.getDate()).padStart(2, '0')}`;
};

const formatSlotTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const formatSlotWeekday = (weekday: number): string =>
  weekday === 7 ? 'Chủ nhật' : `Thứ ${weekday + 1}`;

const SessionCreatePage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [currentStep, setCurrentStep] = useState(DETAILS_STEP_INDEX);
  const [sections, setSections] = useState<TeachingSectionOption[]>([]);
  const [isLoadingSections, setIsLoadingSections] = useState(false);
  const [sectionsLoadError, setSectionsLoadError] = useState(false);
  const [sectionsRetryCount, setSectionsRetryCount] = useState(0);
  const [rooms, setRooms] = useState<
    Awaited<ReturnType<typeof locationRegistryApi.listRooms>>
  >([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [roomsLoadError, setRoomsLoadError] = useState(false);
  const [isSlotEditorOpen, setIsSlotEditorOpen] = useState(false);
  const [slotScheduleMode, setSlotScheduleMode] = useState<
    'weekly' | 'specific'
  >('weekly');
  const [slotDay, setSlotDay] = useState('1');
  const [slotDate, setSlotDate] = useState('');
  const [slotStart, setSlotStart] = useState(DEFAULT_CLASS_PERIOD_START);
  const [slotEnd, setSlotEnd] = useState(DEFAULT_CLASS_PERIOD_END);
  const [slotRoomId, setSlotRoomId] = useState('');
  const [isAddingSlot, setIsAddingSlot] = useState(false);
  const [selectedSectionId, setSelectedSectionId] = useState<number | null>(
    null,
  );
  const [selectedSlotId, setSelectedSlotId] = useState<number | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);

  const {
    control,
    register,
    getValues,
    setValue,
    setError,
    clearErrors,
    handleSubmit,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<SessionFormValues>({
    defaultValues: createDefaultSessionFormValues(),
  });

  const latitude = useWatch({ control, name: 'latitude' });
  const longitude = useWatch({ control, name: 'longitude' });
  const radius = useWatch({ control, name: 'radius' });
  const title = useWatch({ control, name: 'title' });
  const openDate = useWatch({ control, name: 'openDate' });
  const openTime = useWatch({ control, name: 'openTime' });
  const closeDate = useWatch({ control, name: 'closeDate' });
  const closeTime = useWatch({ control, name: 'closeTime' });
  const unitInclude = useWatch({ control, name: 'unitInclude' });
  const unitExclude = useWatch({ control, name: 'unitExclude' });
  const tagInclude = useWatch({ control, name: 'tagInclude' });
  const tagExclude = useWatch({ control, name: 'tagExclude' });
  const codeIncludeText = useWatch({ control, name: 'codeIncludeText' });
  const codeExcludeText = useWatch({ control, name: 'codeExcludeText' });
  const cohortInclude = useWatch({ control, name: 'cohortInclude' });
  const cohortExclude = useWatch({ control, name: 'cohortExclude' });
  const bleVerificationMode = useWatch({
    control,
    name: 'bleVerificationMode',
  });
  const bleRssiThreshold = useWatch({
    control,
    name: 'bleRssiThreshold',
  });

  useEffect(() => {
    let active = true;
    setIsLoadingSections(true);
    setSectionsLoadError(false);
    attendanceSessionsApi
      .getTeachingSections()
      .then((items) => {
        if (active) setSections(items);
      })
      .catch((error: unknown) => {
        if (active) {
          setSectionsLoadError(true);
          toast.error(
            error instanceof Error
              ? error.message
              : 'Không tải được danh sách lớp học phần',
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingSections(false);
      });

    return () => {
      active = false;
    };
  }, [sectionsRetryCount]);

  useEffect(() => {
    let active = true;
    setIsLoadingRooms(true);
    locationRegistryApi
      .listRooms(false)
      .then((items) => {
        if (active) setRooms(items);
      })
      .catch((error: unknown) => {
        if (active) {
          setRoomsLoadError(true);
          toast.error(
            error instanceof Error
              ? error.message
              : 'Không tải được danh sách phòng học',
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingRooms(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedSection = sections.find(
    (section) => section.id === selectedSectionId,
  );
  const selectedSlot = selectedSection?.timetable.find(
    (slot) => slot.id === selectedSlotId,
  );
  const selectedPreset = selectedPresetId
    ? findPresetById(selectedPresetId) ?? null
    : null;
  const hasSelectedSlotOrPreset = Boolean(selectedSlot || selectedPreset);
  useEffect(() => {
    setIsSlotEditorOpen(
      Boolean(selectedSection && selectedSection.timetable.length === 0),
    );
  }, [selectedSection?.id, selectedSection?.timetable.length]);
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
  const accuracyThreshold =
    typeof selectedBuilding?.gpsAccuracyThreshold === 'number' &&
    Number.isFinite(selectedBuilding.gpsAccuracyThreshold) &&
    selectedBuilding.gpsAccuracyThreshold > 0
      ? selectedBuilding.gpsAccuracyThreshold
      : null;
  const isSelectedLocationReady =
    selectedRoom?.status === 'ACTIVE' &&
    selectedBuilding?.type === 'BUILDING' &&
    selectedBuilding.status === 'ACTIVE' &&
    selectedBuilding.verified &&
    typeof selectedBuilding.geofenceRadius === 'number' &&
    selectedBuilding.geofenceRadius > 0 &&
    accuracyThreshold !== null;

  const roomIsActive = selectedRoom?.status === 'ACTIVE';
  const buildingIsActive =
    selectedBuilding?.type === 'BUILDING' &&
    selectedBuilding.status === 'ACTIVE';
  const buildingGpsIsVerified =
    selectedBuilding?.verified === true &&
    typeof selectedBuilding.geofenceRadius === 'number' &&
    selectedBuilding.geofenceRadius > 0 &&
    accuracyThreshold !== null;

  useEffect(() => {
    if (!selectedBuilding) {
      setValue('latitude', Number.NaN, { shouldValidate: true });
      setValue('longitude', Number.NaN, { shouldValidate: true });
      return;
    }
    setValue('latitude', selectedBuilding.latitude, {
      shouldValidate: true,
    });
    setValue('longitude', selectedBuilding.longitude, {
      shouldValidate: true,
    });
    if (selectedBuilding.geofenceRadius !== null) {
      setValue('radius', selectedBuilding.geofenceRadius, {
        shouldValidate: true,
      });
    } else {
      setValue('radius', Number.NaN, { shouldValidate: true });
    }
  }, [selectedBuilding, setValue]);

  const hasCoordinates =
    Number.isFinite(latitude) &&
    latitude >= LATITUDE_MIN &&
    latitude <= LATITUDE_MAX &&
    Number.isFinite(longitude) &&
    longitude >= LONGITUDE_MIN &&
    longitude <= LONGITUDE_MAX;
  const canOpenMap =
    hasCoordinates && Number.isFinite(radius) && radius >= RADIUS_MIN;
  const openAt = combineLocalDateTime(openDate, openTime);
  const closeAt = combineLocalDateTime(closeDate, closeTime);
  const isTimeRangeReady = isCloseAfterOpen(openAt, closeAt);
  const durationMinutes = isTimeRangeReady
    ? Math.round((Date.parse(closeAt) - Date.parse(openAt)) / 60_000)
    : null;
  const durationLabel =
    durationMinutes === null
      ? 'Chưa hợp lệ'
      : [
          durationMinutes >= 60
            ? `${Math.floor(durationMinutes / 60)} giờ`
            : '',
          durationMinutes % 60 > 0 ? `${durationMinutes % 60} phút` : '',
        ]
          .filter(Boolean)
          .join(' ') || 'Dưới 1 phút';
  const isRssiThresholdReady =
    Number.isFinite(bleRssiThreshold) &&
    bleRssiThreshold >= -100 &&
    bleRssiThreshold <= -30;
  const isFloorReady =
    bleVerificationMode !== 'REQUIRED' || selectedFloorSupportsBle;
  const canContinue =
    Boolean(title.trim()) &&
    Boolean(selectedSection && hasSelectedSlotOrPreset) &&
    isSelectedLocationReady &&
    canOpenMap &&
    isTimeRangeReady &&
    isRssiThresholdReady &&
    isFloorReady;

  const participantRuleCount =
    unitInclude.length +
    unitExclude.length +
    tagInclude.length +
    tagExclude.length +
    parseParticipantCodes(codeIncludeText).length +
    parseParticipantCodes(codeExcludeText).length +
    cohortInclude.length +
    cohortExclude.length;

  const createWarnings = [
    participantRuleCount === 0
      ? t('sessions.form.participantCodesRequired')
      : null,
    bleVerificationMode === 'REQUIRED' && !selectedFloorSupportsBle
      ? 'Phòng cần có số tầng dạng số (-5 đến 120) trước khi bật chế độ BLE bắt buộc.'
      : null,
  ].filter((warning): warning is string => warning !== null);

  useEffect(() => {
    if (participantRuleCount > 0) clearErrors('codeIncludeText');
  }, [clearErrors, participantRuleCount]);

  const handleAddTimetableSlot = async () => {
    if (!selectedSection) return;

    const [startHour, startMinutePart] = slotStart.split(':').map(Number);
    const [endHour, endMinutePart] = slotEnd.split(':').map(Number);
    const startMinute = startHour * 60 + startMinutePart;
    const endMinute = endHour * 60 + endMinutePart;
    if (endMinute <= startMinute) {
      toast.error(t('sessions.form.slotTimeInvalid'));
      return;
    }

    const termStart = selectedSection.term.startDate.slice(0, 10);
    const termEnd = selectedSection.term.endDate.slice(0, 10);
    if (
      slotScheduleMode === 'specific' &&
      (!slotDate || slotDate < termStart || slotDate > termEnd)
    ) {
      toast.error(t('sessions.form.slotDateInvalid'));
      return;
    }

    const dayOfWeek =
      slotScheduleMode === 'weekly'
        ? Number(slotDay)
        : new Date(`${slotDate}T00:00:00Z`).getUTCDay() || 7;
    const roomId = slotRoomId ? Number(slotRoomId) : undefined;

    setIsAddingSlot(true);
    let createdSlot: { id: number };
    try {
      createdSlot = await courseSectionsApi.createTimetableSlot(
        selectedSection.id,
        {
          ...(slotScheduleMode === 'weekly'
            ? { dayOfWeek }
            : { scheduledDate: slotDate }),
          startMinute,
          endMinute,
          ...(roomId !== undefined ? { roomId } : {}),
        },
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t('sessions.form.slotAddError'),
      );
      setIsAddingSlot(false);
      return;
    }

    const sessionDate =
      slotScheduleMode === 'specific'
        ? slotDate
        : nextDateForWeekday(openDate, dayOfWeek);
    setValue('openDate', sessionDate, { shouldDirty: true });
    setValue('closeDate', sessionDate, { shouldDirty: true });
    setValue('openTime', slotStart, { shouldDirty: true });
    setValue('closeTime', slotEnd, { shouldDirty: true });
    setIsSlotEditorOpen(false);
    toast.success(t('sessions.form.slotAdded'));

    try {
      const updatedSections = await attendanceSessionsApi.getTeachingSections();
      setSections(updatedSections);
      setSelectedPresetId(null);
      setSelectedSlotId(createdSlot.id);
    } catch {
      setSectionsLoadError(true);
      toast.error(t('sessions.form.slotRefreshError'));
    } finally {
      setIsAddingSlot(false);
    }
  };

  const validateTimeRange = (values: SessionFormValues): boolean => {
    const openAt = combineLocalDateTime(values.openDate, values.openTime);
    const closeAt = combineLocalDateTime(values.closeDate, values.closeTime);
    if (isCloseAfterOpen(openAt, closeAt)) {
      clearErrors('closeTime');
      return true;
    }
    setError('closeTime', {
      type: 'validate',
      message: t('sessions.form.timeRangeInvalid'),
    });
    return false;
  };

  const handleNextStep = async () => {
    if (!selectedSection || !hasSelectedSlotOrPreset) {
      toast.error('Vui lòng chọn lớp học phần và ca học');
      return;
    }
    if (!isSelectedLocationReady) {
      toast.error('Phòng học chưa liên kết với Building đã hiệu chuẩn GPS');
      return;
    }
    if (
      bleVerificationMode === 'REQUIRED' &&
      !selectedFloorSupportsBle
    ) {
      toast.error('Chế độ BLE bắt buộc cần cấu hình tầng từ -5 đến 120 dạng số.');
      return;
    }

    const isDetailsValid = await trigger(DETAILS_STEP_FIELDS, {
      shouldFocus: true,
    });
    if (!isDetailsValid || !validateTimeRange(getValues())) return;
    setCurrentStep(PARTICIPANTS_STEP_INDEX);
  };

  const handlePreviousStep = () => setCurrentStep(DETAILS_STEP_INDEX);

  const handleFormSubmit = async (values: SessionFormValues) => {
    // Defensive: nếu vẫn ở bước 1, chuyển bước thay vì submit
    if (currentStep === DETAILS_STEP_INDEX) {
      await handleNextStep();
      return;
    }

    if (participantRuleCount === 0) {
      setError('codeIncludeText', {
        type: 'validate',
        message: t('sessions.form.participantCodesRequired'),
      });
      return;
    }

    if (
      !Number.isFinite(values.latitude) ||
      !Number.isFinite(values.longitude)
    ) {
      toast.error(t('sessions.form.mapNeedsCoordinates'));
      return;
    }
    if (!selectedSection || !hasSelectedSlotOrPreset || !isSelectedLocationReady) {
      toast.error('Vui lòng chọn lớp học phần có phòng đã hiệu chuẩn GPS và ca học');
      setCurrentStep(DETAILS_STEP_INDEX);
      return;
    }
    if (
      values.bleVerificationMode === 'REQUIRED' &&
      !selectedFloorSupportsBle
    ) {
      toast.error('Chế độ BLE bắt buộc cần cấu hình tầng từ -5 đến 120 dạng số.');
      setCurrentStep(DETAILS_STEP_INDEX);
      return;
    }

    if (!validateTimeRange(values)) return;

    try {
      let resolvedSlotId = selectedSlot?.id ?? 0;
      if (resolvedSlotId <= 0 && selectedPreset) {
        const startMinute = toMinutes(selectedPreset.startTime);
        const endMinute = toMinutes(selectedPreset.endTime);
        const parsedDate = new Date(`${values.openDate}T00:00:00`);
        const weekday = Number.isNaN(parsedDate.getTime())
          ? null
          : parsedDate.getDay() === 0
            ? 7
            : parsedDate.getDay();
        const matched = selectedSection.timetable.find(
          (slot) =>
            slot.startMinute === startMinute &&
            slot.endMinute === endMinute &&
            (slot.scheduledDate?.slice(0, 10) === values.openDate ||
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

      const request = buildCreateSessionRequest(values);
      const created: unknown = await attendanceSessionsApi.create(
        {
          ...request,
          courseSectionId: selectedSection.id,
          timetableSlotId: resolvedSlotId,
        },
      );
      if (!isAttendanceSession(created)) {
        throw new Error('Unexpected attendance session response');
      }
      toast.success(t('sessions.createSuccess'));
      navigate(ROUTE_PATHS.attendanceSessions);
    } catch (error) {
      logSessionError('create', error);
      toast.error(t(resolveSessionErrorKey(error, 'create')));
    }
  };

  const steps: SessionStep[] = [
    {
      title: t('sessions.form.step.details.title'),
      description: t('sessions.form.step.details.description'),
    },
    {
      title: t('sessions.form.step.participants.title'),
      description: t('sessions.form.step.participants.description'),
    },
  ];

  const isDetailsStep = currentStep === DETAILS_STEP_INDEX;
  const readinessItems = [
    {
      label: t('sessions.form.readiness.title'),
      ready: Boolean(title.trim()),
    },
    {
      label: t('sessions.form.readiness.section'),
      ready: Boolean(selectedSection && hasSelectedSlotOrPreset),
    },
    {
      label: selectedRoom
        ? `${t('sessions.form.readiness.room')} ${selectedRoom.code}`
        : t('sessions.form.readiness.room'),
      ready: Boolean(roomIsActive),
    },
    {
      label: selectedBuilding
        ? `${t('sessions.form.readiness.building')} ${selectedBuilding.code}`
        : t('sessions.form.readiness.building'),
      ready: Boolean(buildingIsActive),
    },
    {
      label: t('sessions.form.readiness.gpsVerified'),
      ready: Boolean(buildingGpsIsVerified),
    },
    {
      label: `${t('sessions.form.readiness.accuracy')}: ${accuracyThreshold === null ? t('sessions.form.notSet') : `${accuracyThreshold} m`}`,
      ready: accuracyThreshold !== null,
    },
    {
      label: `${t('sessions.form.readiness.geofence')}: ${Number.isFinite(radius) ? `${radius} m` : t('sessions.form.notSet')}`,
      ready: canOpenMap,
    },
    {
      label: `${t('sessions.form.readiness.duration')}: ${durationLabel}`,
      ready: isTimeRangeReady,
    },
    {
      label:
        bleVerificationMode === 'REQUIRED'
          ? `${t('sessions.form.readiness.floor')}: ${selectedRoom?.floor || t('sessions.form.notSet')}`
          : t('sessions.form.readiness.floorOptional'),
      ready: isFloorReady,
    },
  ];

  return (
    <div className="h-full min-h-0 overflow-hidden bg-surface-subtle">
      <Panel className="flex h-full min-h-0 flex-col">
        <header className="shrink-0 border-b border-line bg-surface px-5 py-4 sm:px-8">
          {!isDetailsStep && (
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
              {t('sessions.form.breadcrumbOverview')}{' '}
              <span className="mx-1 text-muted-soft">/</span>{' '}
              {t('sessions.form.breadcrumbCreate')}
            </p>
          )}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-ink sm:text-xl">
                {t('sessions.form.heading')}
              </h1>
              <p className="mt-1 text-xs text-muted sm:text-sm">
                {t('sessions.form.description')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(ROUTE_PATHS.attendanceSessions)}
              aria-label={t('sessions.form.close')}
              title={t('sessions.form.close')}
              className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface text-muted transition-colors hover:border-accent-strong hover:text-accent-strong"
            >
              <MdClose aria-hidden="true" />
            </button>
          </div>
        </header>

        <PanelBody className="overflow-hidden">
          <form
            id="create-session-form"
            onSubmit={handleSubmit(handleFormSubmit)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                currentStep === DETAILS_STEP_INDEX &&
                (e.target as HTMLElement).tagName !== 'TEXTAREA'
              ) {
                e.preventDefault();
                void handleNextStep();
              }
            }}
            className="h-full w-full overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
            noValidate
          >
            <div className="mx-auto w-full max-w-6xl">
              <SessionStepIndicator steps={steps} currentStep={currentStep} />

              {isDetailsStep ? (
                <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(18rem,0.9fr)]">
                  <div className="flex flex-col gap-4">
                    <section className="space-y-4 rounded-xl border border-line bg-surface p-4">
                      <h2 className="text-sm font-bold text-ink">
                        {t('sessions.form.basicInfo')}
                      </h2>
                      <label className="block text-xs font-medium text-muted">
                        <span className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-ink">
                        <MdOutlineTitle className="text-accent-strong text-sm" />
                        {t('sessions.form.title')}{' '}
                        <span className="text-danger">*</span>
                        </span>
                        <input
                          type="text"
                          placeholder={t('sessions.form.titlePlaceholder')}
                          aria-invalid={Boolean(errors.title)}
                          {...register('title', {
                            required: t('sessions.form.titleRequired'),
                          })}
                          className={INPUT_CLASS}
                        />
                        {errors.title && (
                          <p className="text-danger mt-1 text-xs">
                            {errors.title.message}
                          </p>
                        )}
                      </label>

                      <label className="block text-xs font-medium text-muted">
                        Lớp học phần <span className="text-danger">*</span>
                        <select
                          value={selectedSectionId ?? ''}
                          onChange={(event) => {
                            setSelectedSectionId(
                              event.target.value
                                ? Number(event.target.value)
                                : null,
                            );
                            setSelectedSlotId(null);
                            setSelectedPresetId(null);
                          }}
                          disabled={isLoadingSections || sections.length === 0}
                          className={`${INPUT_CLASS} mt-1.5`}
                        >
                          <option value="">
                            {isLoadingSections
                              ? 'Đang tải lớp học phần…'
                              : 'Chọn lớp học phần'}
                          </option>
                          {sections.map((section) => (
                            <option key={section.id} value={section.id}>
                              {section.course.code} — {section.course.name} ({section.code})
                            </option>
                          ))}
                        </select>
                      </label>

                      {!isLoadingSections && sectionsLoadError && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
                        >
                          <span>{t('sessions.form.sectionsLoadError')}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSectionsRetryCount((count) => count + 1)
                            }
                            className="font-bold underline"
                          >
                            {t('sessions.form.retrySections')}
                          </button>
                        </div>
                      )}

                      {!isLoadingSections &&
                        !sectionsLoadError &&
                        sections.length === 0 && (
                          <p
                            role="status"
                            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"
                          >
                            {t('sessions.form.noAssignedSections')}
                          </p>
                        )}

                      {selectedSection && (
                        <>
                          <label className="block text-xs font-medium text-muted">
                            Ca học trong thời khóa biểu{' '}
                            <span className="text-danger">*</span>
                            <select
                              value={
                                selectedPresetId
                                  ? `preset:${selectedPresetId}`
                                  : selectedSlotId !== null
                                    ? String(selectedSlotId)
                                    : ''
                              }
                              onChange={(event) => {
                                const raw = event.target.value;
                                if (!raw) {
                                  setSelectedSlotId(null);
                                  setSelectedPresetId(null);
                                  return;
                                }
                                if (raw.startsWith('preset:')) {
                                  const presetId = raw.slice('preset:'.length);
                                  const preset = findPresetById(presetId);
                                  setSelectedSlotId(null);
                                  setSelectedPresetId(preset ? preset.id : null);
                                  if (preset) {
                                    setValue('openTime', preset.startTime, {
                                      shouldDirty: true,
                                    });
                                    setValue('closeTime', preset.endTime, {
                                      shouldDirty: true,
                                    });
                                    if (openDate) {
                                      setValue('closeDate', openDate, {
                                        shouldDirty: true,
                                      });
                                    }
                                  }
                                  return;
                                }
                                const slotId = Number(raw);
                                setSelectedPresetId(null);
                                setSelectedSlotId(slotId);
                                const slot = selectedSection.timetable.find(
                                  (item) => item.id === slotId,
                                );
                                if (!slot) return;

                                const date = slot.scheduledDate
                                  ? slot.scheduledDate.slice(0, 10)
                                  : nextDateForWeekday(
                                      openDate,
                                      slot.dayOfWeek,
                                    );
                                setValue('openDate', date, {
                                  shouldDirty: true,
                                });
                                setValue('closeDate', date, {
                                  shouldDirty: true,
                                });
                                setValue('openTime', formatSlotTime(slot.startMinute), {
                                  shouldDirty: true,
                                });
                                setValue('closeTime', formatSlotTime(slot.endMinute), {
                                  shouldDirty: true,
                                });
                              }}
                              className={`${INPUT_CLASS} mt-1.5`}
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
                                        ? `${slot.scheduledDate.slice(0, 10)} · `
                                        : `${formatSlotWeekday(slot.dayOfWeek)} hằng tuần · `}
                                      {formatSlotTime(slot.startMinute)}–{formatSlotTime(slot.endMinute)}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          </label>
                          {selectedSection.timetable.length === 0 && (
                            <p
                              role="status"
                              className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"
                            >
                              {t('sessions.form.noAssignedTimetable')}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-muted">
                              {selectedSection.activeEnrollmentCount} sinh viên active trong roster của lớp.
                              {selectedRoom
                                ? ` Phòng ${selectedRoom.code} — ${selectedRoom.name}.`
                                : ' Chưa gán phòng học.'}
                            </p>
                            <button
                              type="button"
                              aria-expanded={isSlotEditorOpen}
                              aria-controls="timetable-slot-editor"
                              onClick={() =>
                                setIsSlotEditorOpen((isOpen) => !isOpen)
                              }
                              className="shrink-0 rounded-lg border border-accent-strong px-3 py-2 text-xs font-semibold text-accent-strong transition-colors hover:bg-accent-soft"
                            >
                              {t(
                                isSlotEditorOpen
                                  ? 'sessions.form.slotHide'
                                  : 'sessions.form.slotShow',
                              )}
                            </button>
                          </div>

                          {isSlotEditorOpen && (
                            <section
                              id="timetable-slot-editor"
                              aria-labelledby="timetable-slot-editor-title"
                              className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4"
                            >
                              <div className="flex items-start gap-3">
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                                  02
                                </span>
                                <div>
                                  <h3
                                    id="timetable-slot-editor-title"
                                    className="text-sm font-bold text-ink"
                                  >
                                    {t('sessions.form.slotSetupTitle')}
                                  </h3>
                                  <p className="mt-1 text-xs leading-5 text-muted">
                                    {t('sessions.form.slotSetupDescription')}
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

                              <div
                                className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.stopPropagation();
                                  }
                                }}
                              >
                                <label className="block text-xs font-medium text-muted">
                                  {t('sessions.form.slotScheduleMode')}
                                  <select
                                    value={slotScheduleMode}
                                    onChange={(event) =>
                                      setSlotScheduleMode(
                                        event.target.value as
                                          | 'weekly'
                                          | 'specific',
                                      )
                                    }
                                    className={`${INPUT_CLASS} mt-1.5`}
                                  >
                                    <option value="weekly">
                                      {t('sessions.form.slotWeekly')}
                                    </option>
                                    <option value="specific">
                                      {t('sessions.form.slotSpecific')}
                                    </option>
                                  </select>
                                </label>

                                {slotScheduleMode === 'weekly' ? (
                                  <label className="block text-xs font-medium text-muted">
                                    {t('sessions.form.slotDay')}
                                    <select
                                      value={slotDay}
                                      onChange={(event) =>
                                        setSlotDay(event.target.value)
                                      }
                                      className={`${INPUT_CLASS} mt-1.5`}
                                    >
                                      <option value="1">
                                        {t('sessions.form.slotMonday')}
                                      </option>
                                      <option value="2">
                                        {t('sessions.form.slotTuesday')}
                                      </option>
                                      <option value="3">
                                        {t('sessions.form.slotWednesday')}
                                      </option>
                                      <option value="4">
                                        {t('sessions.form.slotThursday')}
                                      </option>
                                      <option value="5">
                                        {t('sessions.form.slotFriday')}
                                      </option>
                                      <option value="6">
                                        {t('sessions.form.slotSaturday')}
                                      </option>
                                      <option value="7">
                                        {t('sessions.form.slotSunday')}
                                      </option>
                                    </select>
                                  </label>
                                ) : (
                                  <label className="block text-xs font-medium text-muted">
                                    {t('sessions.form.slotDate')}
                                    <input
                                      type="date"
                                      min={selectedSection.term.startDate.slice(
                                        0,
                                        10,
                                      )}
                                      max={selectedSection.term.endDate.slice(
                                        0,
                                        10,
                                      )}
                                      value={slotDate}
                                      onChange={(event) =>
                                        setSlotDate(event.target.value)
                                      }
                                      className={`${INPUT_CLASS} mt-1.5`}
                                    />
                                  </label>
                                )}

                                <label className="block text-xs font-medium text-muted">
                                  {t('sessions.form.slotRoom')}
                                  <select
                                    value={slotRoomId}
                                    onChange={(event) =>
                                      setSlotRoomId(event.target.value)
                                    }
                                    className={`${INPUT_CLASS} mt-1.5`}
                                  >
                                    <option value="">
                                      {t('sessions.form.slotDefaultRoom')}
                                    </option>
                                    {rooms
                                      .filter((room) => room.status === 'ACTIVE')
                                      .map((room) => (
                                        <option key={room.id} value={room.id}>
                                          {room.code === room.name
                                            ? room.code
                                            : `${room.code} — ${room.name}`}
                                        </option>
                                      ))}
                                  </select>
                                </label>

                                <label className="block text-xs font-medium text-muted">
                                  {t('sessions.form.slotStart')}
                                  <input
                                    type="time"
                                    value={slotStart}
                                    onChange={(event) =>
                                      setSlotStart(event.target.value)
                                    }
                                    className={`${INPUT_CLASS} mt-1.5`}
                                  />
                                </label>
                                <label className="block text-xs font-medium text-muted">
                                  {t('sessions.form.slotEnd')}
                                  <input
                                    type="time"
                                    value={slotEnd}
                                    onChange={(event) =>
                                      setSlotEnd(event.target.value)
                                    }
                                    className={`${INPUT_CLASS} mt-1.5`}
                                  />
                                </label>
                                <div className="flex items-end sm:col-span-2 xl:col-span-1">
                                  <button
                                    type="button"
                                    disabled={isAddingSlot}
                                    onClick={() =>
                                      void handleAddTimetableSlot()
                                    }
                                    className="inline-flex min-h-10 items-center rounded-lg bg-accent-strong px-4 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    {t(
                                      isAddingSlot
                                        ? 'sessions.form.slotAdding'
                                        : 'sessions.form.slotAdd',
                                    )}
                                  </button>
                                </div>
                              </div>

                              {roomsLoadError && (
                                <p
                                  role="alert"
                                  className="text-xs text-rose-700"
                                >
                                  {t('sessions.form.roomsLoadError')}
                                </p>
                              )}
                              {rooms.length === 0 &&
                                !roomsLoadError &&
                                !isLoadingRooms && (
                                <p
                                  role="status"
                                  className="text-xs text-amber-800"
                                >
                                  {t('sessions.form.noActiveRooms')}
                                </p>
                              )}
                            </section>
                          )}
                        </>
                      )}

                      {selectedSection &&
                        hasSelectedSlotOrPreset &&
                        !isSelectedLocationReady && (
                          <div
                            role="alert"
                            className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-900"
                          >
                            Phòng phải đang hoạt động và thuộc tòa nhà đã xác minh GPS.
                            {' '}
                            <Link
                              to={ROUTE_PATHS.locationRegistry}
                              className="font-bold underline"
                            >
                              {t('sessions.form.locationRegistryLink')}
                            </Link>
                          </div>
                        )}
                    </section>

                    <section className="order-2 space-y-3 rounded-xl border border-violet-200 bg-violet-50/60 p-4">
                      <div>
                        <h2 className="text-sm font-bold text-ink">
                          Xác thực tầng bằng Bluetooth
                        </h2>
                        <p className="mt-1 text-xs text-muted">
                          RSSI là tín hiệu gần đúng, không đảm bảo phân tầng tuyệt đối. Khi BLE không đạt, điểm danh sẽ chuyển sang REVIEW/QR.
                        </p>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block text-xs font-medium text-muted">
                          Chế độ BLE
                          <select
                            {...register('bleVerificationMode')}
                            className={`${INPUT_CLASS} mt-1.5`}
                          >
                            <option value="DISABLED">Tắt BLE</option>
                            <option value="OPTIONAL">Tùy chọn (GPS/QR dự phòng)</option>
                            <option value="REQUIRED">Bắt buộc, có QR dự phòng</option>
                          </select>
                        </label>
                        <label className="block text-xs font-medium text-muted">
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
                            className={`${INPUT_CLASS} mt-1.5`}
                          />
                        </label>
                      </div>
                      <p className="text-xs text-muted">
                        Mặc định -75 dBm; RSSI được lấy trung bình trong 4 giây. Có thể điều chỉnh ngưỡng theo môi trường thực tế.
                      </p>
                      {selectedRoom && (
                        <p className="text-xs text-muted">
                          Phòng {selectedRoom.code} (tầng {selectedRoom.floor || 'chưa cấu hình'})
                          {bleVerificationMode === 'REQUIRED'
                            ? selectedFloorSupportsBle
                              ? ' hợp lệ khi bật Bắt buộc · Có QR dự phòng.'
                              : ' chưa đủ điều kiện bật Bắt buộc.'
                            : ' · BLE bắt buộc cần tầng dạng số từ -5 đến 120.'}
                        </p>
                      )}
                      {!isRssiThresholdReady && (
                        <p role="alert" className="text-xs font-medium text-amber-800">
                          Ngưỡng RSSI phải nằm trong khoảng -100 đến -30 dBm.
                        </p>
                      )}
                      {bleVerificationMode === 'REQUIRED' &&
                        !selectedFloorSupportsBle && (
                          <p role="alert" className="text-xs font-medium text-amber-800">
                            Phòng cần có số tầng dạng số (-5 đến 120) trước khi bật chế độ bắt buộc.
                          </p>
                        )}
                      {bleVerificationMode === 'REQUIRED' && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                          Lưu ý môi trường: BLE bắt buộc chỉ hoạt động trên bản build native (không hỗ trợ trên Web hoặc Expo Go). Nên giữ ở <strong>OPTIONAL</strong> hoặc <strong>DISABLED</strong> cho tới khi đã đo RSSI thực địa theo tầng.
                        </p>
                      )}
                    </section>

                    {/* Thời gian — gọn 1 card, 2 hàng */}
                    <div className="order-1 rounded-xl border border-line bg-surface p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <MdAccessTime
                            className="text-accent-strong text-sm"
                            aria-hidden="true"
                          />
                          <span className="text-sm font-semibold text-ink">
                            {t('sessions.form.timeSection')}
                          </span>
                        </div>
                        <span className="text-[11px] text-muted">
                          Độc lập với ca học — có thể chỉnh tùy ý
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="block min-w-0 text-[12px] font-bold text-ink">
                          Ngày <span className="text-danger">*</span>
                          <input
                            type="date"
                            {...register('openDate', {
                              required: t('sessions.form.openTimeRequired'),
                              onChange: (event) => {
                                setValue('closeDate', event.target.value, {
                                  shouldDirty: true,
                                  shouldValidate: true,
                                  shouldTouch: true,
                                });
                              },
                            })}
                            aria-label="Ngày"
                            aria-invalid={Boolean(errors.openDate)}
                            className={`${INPUT_CLASS} mt-1.5 min-w-0 text-[13px]`}
                          />
                        </label>
                        <input
                          type="hidden"
                          {...register('closeDate', {
                            required: t('sessions.form.closeTimeRequired'),
                          })}
                        />

                        <label className="block min-w-0 text-[12px] font-bold text-ink">
                          Giờ bắt đầu <span className="text-danger">*</span>
                          <input
                            type="time"
                            {...register('openTime', {
                              required: t('sessions.form.openTimeRequired'),
                            })}
                            aria-label="Giờ bắt đầu"
                            aria-invalid={Boolean(errors.openTime)}
                            className={`${INPUT_CLASS} mt-1.5 min-w-0 text-[13px]`}
                          />
                        </label>

                        <label className="block min-w-0 text-[12px] font-bold text-ink">
                          Giờ kết thúc <span className="text-danger">*</span>
                          <input
                            type="time"
                            {...register('closeTime', {
                              required: t('sessions.form.closeTimeRequired'),
                            })}
                            aria-label="Giờ kết thúc"
                            aria-invalid={Boolean(errors.closeTime)}
                            className={`${INPUT_CLASS} mt-1.5 min-w-0 text-[13px]`}
                          />
                        </label>
                      </div>

                      {(errors.openDate ||
                        errors.openTime ||
                        errors.closeDate ||
                        errors.closeTime) && (
                        <div className="mt-2 space-y-1">
                          {errors.openDate && (
                            <p className="text-danger text-xs">
                              {errors.openDate.message}
                            </p>
                          )}
                          {errors.openTime && (
                            <p className="text-danger text-xs">
                              {errors.openTime.message}
                            </p>
                          )}
                          {errors.closeDate && (
                            <p className="text-danger text-xs">
                              {errors.closeDate.message}
                            </p>
                          )}
                          {errors.closeTime && (
                            <p className="text-danger text-xs">
                              {errors.closeTime.message}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <aside className="space-y-4 lg:sticky lg:top-0">
                    <section className="rounded-xl border border-line bg-surface p-4">
                      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink">
                        <MdLocationOn
                          aria-hidden="true"
                          className="text-accent-strong"
                        />
                        {t('sessions.form.mapReadOnly')}
                      </h2>
                      {selectedBuilding &&
                      isSelectedLocationReady &&
                      hasCoordinates &&
                      canOpenMap ? (
                        <>
                          <div className="relative">
                            <SessionLocationMap
                              latitude={latitude}
                              longitude={longitude}
                              radius={radius}
                              readOnly
                              containerClassName="relative z-0 h-[190px] w-full overflow-hidden rounded-lg border border-line"
                              onChange={() => undefined}
                            />
                            <span className="absolute left-2 top-2 z-[500] rounded-md bg-white/95 px-2 py-1 text-[10px] font-semibold text-ink shadow">
                              {selectedBuilding.code}
                            </span>
                            <span className="absolute bottom-2 right-2 z-[500] rounded-md bg-white/95 px-2 py-1 text-[10px] text-ink shadow">
                              Bán kính: {radius} m
                            </span>
                          </div>
                          <p className="mt-2 text-xs text-muted">
                            <MdDomain className="mr-1 inline" aria-hidden="true" />
                            {selectedBuilding.name} · GPS đã xác minh
                          </p>
                        </>
                      ) : (
                        <div className="grid h-[190px] place-items-center rounded-lg border border-dashed border-line bg-surface-subtle px-5 text-center text-xs text-muted">
                          {t('sessions.form.locationMapUnavailable')}
                        </div>
                      )}
                      <Link
                        to={ROUTE_PATHS.locationRegistry}
                        className="mt-3 inline-flex text-xs font-semibold text-accent-strong hover:underline"
                      >
                        {t('sessions.form.locationRegistryLink')}
                      </Link>
                    </section>

                    <section className="rounded-xl border border-line bg-surface p-4">
                      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink">
                        <MdCheckCircle
                          aria-hidden="true"
                          className="text-accent-strong"
                        />
                        {t('sessions.form.configurationSummary')}
                      </h2>
                      <ul className="space-y-2.5">
                        {readinessItems.map((item) => (
                          <li
                            key={item.label}
                            className="flex items-start gap-2 text-xs"
                          >
                            <MdCheckCircle
                              aria-hidden="true"
                              className={`mt-0.5 shrink-0 ${item.ready ? 'text-emerald-600' : 'text-amber-600'}`}
                            />
                            <span className={item.ready ? 'text-muted' : 'font-medium text-amber-800'}>
                              {item.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 border-t border-line pt-3 text-[11px] leading-5 text-muted">
                        {selectedSection
                          ? t('sessions.form.rosterSummary', {
                              count: selectedSection.activeEnrollmentCount,
                            })
                          : t('sessions.form.rosterDefault')}
                        {' '}
                        {t('sessions.form.gpsSnapshotSummary')}
                      </p>
                    </section>
                  </aside>
                </div>
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink">
                      <MdCheckCircle
                        aria-hidden="true"
                        className="text-emerald-600"
                      />
                      {t('sessions.form.rosterSource', {
                        count: selectedSection?.activeEnrollmentCount ?? 0,
                      })}
                    </p>
                    <button
                      type="button"
                      onClick={handlePreviousStep}
                      className="text-xs font-bold text-accent-strong hover:underline"
                    >
                      {t('sessions.form.editDetails')}
                    </button>
                  </div>

                  {cohortInclude.length > 0 && (
                    <div
                      role="status"
                      className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-900"
                    >
                      <MdCheckCircle
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-amber-700"
                      />
                      {t('sessions.form.cohortReplacesRoster')}
                    </div>
                  )}

                  <p className="mb-3 text-xs leading-5 text-muted">
                    {t('sessions.form.participantsStepNote')}
                  </p>

                  {errors.codeIncludeText && (
                    <div
                      role="alert"
                      className="mb-4 rounded-lg border border-danger bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                    >
                      {errors.codeIncludeText.message}
                    </div>
                  )}

                  <ParticipantCriteriaEditor
                    control={control}
                    setValue={setValue}
                    activeEnrollmentCount={
                      selectedSection?.activeEnrollmentCount ?? 0
                    }
                  />
                  {createWarnings.length > 0 && (
                    <div
                      role="alert"
                      className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
                    >
                      <p className="mb-1 font-bold">
                        {t('sessions.form.createWarningsHeading')}
                      </p>
                      <ul className="list-disc space-y-1 pl-4">
                        {createWarnings.map((warning) => (
                          <li key={warning}>{warning}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {/* Footer nút */}
            </div>
          </form>
        </PanelBody>

        <PanelFooter className="bg-surface">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3">
            {isDetailsStep ? (
              <button
                type="button"
                onClick={() => navigate(ROUTE_PATHS.attendanceSessions)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-5 text-xs font-bold text-ink transition-colors hover:border-accent-strong hover:text-accent-strong"
              >
                {t('sessions.form.cancel')}
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePreviousStep}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-xs font-bold text-ink transition-colors hover:border-accent-strong hover:text-accent-strong"
              >
                <MdArrowBack aria-hidden="true" />
                {t('sessions.form.backToStepOne')}
              </button>
            )}

            {isDetailsStep ? (
              <button
                type="button"
                onClick={() => void handleNextStep()}
                disabled={!canContinue}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent-strong px-5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('sessions.form.continueToParticipants')}
                <MdArrowForward aria-hidden="true" />
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate(ROUTE_PATHS.attendanceSessions)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-xs font-bold text-ink transition-colors hover:border-accent-strong hover:text-accent-strong"
                >
                  {t('sessions.form.cancel')}
                </button>
                <button
                  type="submit"
                  form="create-session-form"
                  disabled={isSubmitting || createWarnings.length > 0}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent-strong px-5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting
                    ? t('sessions.form.submitting')
                    : t('sessions.form.submit')}
                </button>
              </div>
            )}
          </div>
        </PanelFooter>
      </Panel>
    </div>
  );
};

export default SessionCreatePage;
