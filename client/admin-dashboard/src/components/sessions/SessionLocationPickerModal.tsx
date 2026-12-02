import { useEffect, useState } from 'react';
import { MdClose, MdMyLocation } from 'react-icons/md';

import { SessionLocationMap } from './SessionLocationMap';
import { useTranslation } from '../../hooks/useTranslation';
import { snapRadius } from '../../utils/attendance-sessions/session-form';

type Props = {
  initialLatitude: number;
  initialLongitude: number;
  initialRadius: number;
  onCancel: () => void;
  onConfirm: (next: {
    latitude: number;
    longitude: number;
    radius: number;
  }) => void;
};

export const SessionLocationPickerModal = ({
  initialLatitude,
  initialLongitude,
  initialRadius,
  onCancel,
  onConfirm,
}: Props) => {
  const { t } = useTranslation();

  const [center, setCenter] = useState<[number, number]>([
    initialLatitude,
    initialLongitude,
  ]);
  const [radius, setRadius] = useState(snapRadius(initialRadius));

  // ESC để đóng
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const goToCurrentLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter([
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6)),
        ]);
      },
      () => {
        /* Silent — user tự chọn trên map */
      },
      { enableHighAccuracy: true },
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3">
          <h3 className="text-[14px] font-bold text-ink">
            {t('sessions.form.pickLocationTitle')}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="rounded p-1 text-muted transition-colors hover:text-ink"
            aria-label={t('sessions.form.close')}
          >
            <MdClose />
          </button>
        </div>

        {/* Map */}
        <div className="relative min-h-0 flex-1">
          <SessionLocationMap
            latitude={center[0]}
            longitude={center[1]}
            radius={radius}
            containerClassName="relative z-0 h-full w-full overflow-hidden"
            onChange={(next) => {
              setCenter([next.latitude, next.longitude]);
              setRadius(snapRadius(next.radius));
            }}
          />

          {/* Nút "Lấy vị trí hiện tại" nổi trên map */}
          <button
            type="button"
            onClick={goToCurrentLocation}
            className="absolute right-3 top-3 z-[400] flex items-center gap-1.5 rounded-lg border border-line bg-surface/95 px-3 py-2 text-[12px] font-bold text-ink shadow-md backdrop-blur transition-colors hover:border-accent-strong hover:text-accent-strong"
          >
            <MdMyLocation aria-hidden="true" />
            {t('sessions.form.useCurrentLocation')}
          </button>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3">
          <div className="text-[12px] text-muted">
            <p className="tabular-nums">
              {center[0].toFixed(6)}, {center[1].toFixed(6)}
            </p>
            <p className="font-bold text-ink">{radius} m</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-[12px] font-bold text-ink transition-colors hover:border-accent-strong hover:text-accent-strong"
            >
              {t('sessions.form.cancel')}
            </button>
            <button
              type="button"
              onClick={() =>
                onConfirm({
                  latitude: center[0],
                  longitude: center[1],
                  radius,
                })
              }
              className="rounded-lg bg-accent-strong px-3.5 py-2 text-[12px] font-bold text-white transition-opacity hover:opacity-90"
            >
              {t('sessions.form.confirmLocation')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
