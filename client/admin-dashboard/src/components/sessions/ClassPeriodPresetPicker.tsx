import { useEffect, useMemo, useState } from 'react';
import { MdCheckCircle, MdSchedule } from 'react-icons/md';

import {
  CLASS_PERIOD_BREAKS,
  CLASS_PERIODS,
  CLASS_SESSION_LABELS,
  CLASS_SHIFT_PRESETS,
  findMatchingClassPeriodRange,
  getClassPeriodRange,
  type ClassPeriodRange,
  type ClassSessionPart,
} from '../../utils/attendance-sessions/class-periods';

const SESSION_ORDER: readonly ClassSessionPart[] = [
  'morning',
  'afternoon',
  'evening',
];

type ClassPeriodPresetPickerProps = {
  startTime: string;
  endTime: string;
  onSelect: (range: ClassPeriodRange) => void;
  disabled?: boolean;
  title?: string;
};

/**
 * Bộ chọn ca học / tiết học mặc định (giờ học cố định theo tiết, chỉ thay đổi ngày/tháng/năm).
 */
export const ClassPeriodPresetPicker = ({
  startTime,
  endTime,
  onSelect,
  disabled = false,
  title = 'Chọn ca học / tiết học mặc định',
}: ClassPeriodPresetPickerProps) => {
  const matchedRange = useMemo(
    () => findMatchingClassPeriodRange(startTime, endTime),
    [endTime, startTime],
  );
  const [customStart, setCustomStart] = useState<number>(
    matchedRange?.startPeriod ?? 1,
  );
  const [customEnd, setCustomEnd] = useState<number>(
    matchedRange?.endPeriod ?? 2,
  );

  useEffect(() => {
    if (!matchedRange) return;
    setCustomStart(matchedRange.startPeriod);
    setCustomEnd(matchedRange.endPeriod);
  }, [matchedRange]);

  const endPeriodOptions = CLASS_PERIODS.filter(
    (item) => item.period >= customStart,
  );

  const applyCustomRange = (startPeriod: number, endPeriod: number) => {
    const normalizedEnd = endPeriod < startPeriod ? startPeriod : endPeriod;
    setCustomStart(startPeriod);
    setCustomEnd(normalizedEnd);
    const range = getClassPeriodRange(startPeriod, normalizedEnd);
    if (range) onSelect(range);
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-green-200 bg-page p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-green-900">
          <MdSchedule aria-hidden="true" className="text-green-700" />
          <span>{title}</span>
          {matchedRange && (
            <span className="inline-flex items-center gap-1 rounded-full border border-green-300 bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800">
              <MdCheckCircle aria-hidden="true" className="text-[13px] text-green-700" />
              {matchedRange.label} ({matchedRange.startTime}–{matchedRange.endTime})
            </span>
          )}
        </div>
        <span className="text-[11px] text-green-700/80">
          Giờ cố định theo tiết — chỉ thay đổi ngày/tháng/năm
        </span>
      </div>

      <div className="grid gap-2 lg:grid-cols-3">
        {SESSION_ORDER.map((session) => {
          const presets = CLASS_SHIFT_PRESETS.filter(
            (item) => item.session === session,
          );
          const fullShiftPreset = presets.find(
            (item) => item.endPeriod - item.startPeriod === 3,
          );
          const halfShiftPresets = presets.filter(
            (item) => item.id !== fullShiftPreset?.id,
          );
          const sessionPeriods = CLASS_PERIODS.filter(
            (item) => item.session === session,
          );
          return (
            <div
              key={session}
              className="space-y-1.5 rounded-md border border-green-200 bg-white p-2"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-green-800">
                {CLASS_SESSION_LABELS[session]}
              </p>

              {fullShiftPreset && (() => {
                const isActive =
                  startTime === fullShiftPreset.startTime &&
                  endTime === fullShiftPreset.endTime;
                return (
                  <button
                    key={fullShiftPreset.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={isActive}
                    onClick={() => {
                      setCustomStart(fullShiftPreset.startPeriod);
                      setCustomEnd(fullShiftPreset.endPeriod);
                      onSelect(fullShiftPreset);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                      isActive
                        ? 'border-green-800 bg-green-800 text-white'
                        : 'border-green-300 bg-green-50 text-green-800 hover:border-green-600 hover:bg-green-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 font-bold">
                      {isActive && <MdCheckCircle aria-hidden="true" className="text-[13px]" />}
                      {fullShiftPreset.shortLabel} (4 tiết · {fullShiftPreset.label})
                    </span>
                    <span
                      className={`shrink-0 font-semibold tabular-nums ${
                        isActive ? 'text-white/95' : 'text-green-700'
                      }`}
                    >
                      {fullShiftPreset.startTime}–{fullShiftPreset.endTime}
                    </span>
                  </button>
                );
              })()}

              <div className="grid grid-cols-2 gap-1.5">
                {halfShiftPresets.map((preset) => {
                  const isActive =
                    startTime === preset.startTime &&
                    endTime === preset.endTime;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={isActive}
                      onClick={() => {
                        setCustomStart(preset.startPeriod);
                        setCustomEnd(preset.endPeriod);
                        onSelect(preset);
                      }}
                      className={`rounded-md border px-2 py-1 text-left text-[11px] leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                        isActive
                          ? 'border-green-700 bg-green-700 text-white'
                          : 'border-green-200 bg-white text-green-900 hover:border-green-500 hover:bg-green-50 hover:text-green-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 font-bold">
                        {isActive && <MdCheckCircle aria-hidden="true" className="text-[12px]" />}
                        {preset.label}
                      </span>
                      <span
                        className={`block tabular-nums ${
                          isActive ? 'text-white/90' : 'text-green-700/80'
                        }`}
                      >
                        {preset.startTime}–{preset.endTime}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-1 pt-0.5">
                {sessionPeriods.map((period) => {
                  const isActive =
                    startTime === period.startTime &&
                    endTime === period.endTime;
                  return (
                    <button
                      key={period.period}
                      type="button"
                      disabled={disabled}
                      aria-pressed={isActive}
                      onClick={() =>
                        applyCustomRange(period.period, period.period)
                      }
                      className={`flex items-center justify-between gap-1 rounded border px-1.5 py-0.5 text-[10px] leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                        isActive
                          ? 'border-green-700 bg-green-700 font-bold text-white'
                          : 'border-green-100 bg-surface-subtle text-green-700 hover:border-green-400 hover:bg-green-100 hover:text-green-900'
                      }`}
                    >
                      <span className="font-semibold">T{period.period}</span>
                      <span className="tabular-nums">
                        {period.startTime}–{period.endTime}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-green-800">
          <label className="flex items-center gap-1.5">
            <span>Từ tiết</span>
            <select
              disabled={disabled}
              value={customStart}
              onChange={(event) => {
                const nextStart = Number(event.target.value);
                applyCustomRange(nextStart, customEnd);
              }}
              className="rounded-md border border-green-200 bg-white px-2 py-1 text-xs font-semibold text-green-900 outline-none transition-colors hover:border-green-400 focus:border-green-700 focus:ring-2 focus:ring-green-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {CLASS_PERIODS.map((item) => (
                <option key={item.period} value={item.period}>
                  Tiết {item.period} ({item.startTime})
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            <span>Đến tiết</span>
            <select
              disabled={disabled}
              value={customEnd < customStart ? customStart : customEnd}
              onChange={(event) => {
                const nextEnd = Number(event.target.value);
                applyCustomRange(customStart, nextEnd);
              }}
              className="rounded-md border border-green-200 bg-white px-2 py-1 text-xs font-semibold text-green-900 outline-none transition-colors hover:border-green-400 focus:border-green-700 focus:ring-2 focus:ring-green-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {endPeriodOptions.map((item) => (
                <option key={item.period} value={item.period}>
                  Tiết {item.period} ({item.endTime})
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="text-[11px] text-green-700/80">
          {CLASS_PERIOD_BREAKS.map((item) => item.label).join(' · ')}
        </p>
      </div>
    </div>
  );
};
