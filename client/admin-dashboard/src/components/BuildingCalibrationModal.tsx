import { useEffect, useState } from 'react';
import L from 'leaflet';
import { MdClose, MdMyLocation } from 'react-icons/md';
import {
  Circle,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import type {
  LocationRegistryBuilding,
  UpdateLocationRegistryBuilding,
} from '../api/location-registry.api';
import 'leaflet/dist/leaflet.css';

type Props = {
  building: LocationRegistryBuilding;
  onClose: () => void;
  onSave: (
    buildingId: number,
    update: UpdateLocationRegistryBuilding,
  ) => Promise<void>;
};

type Draft = {
  latitude: string;
  longitude: string;
  geofenceRadius: string;
  gpsAccuracyThreshold: string;
  lecturerValidationRadius: string;
  verified: boolean;
  status: 'ACTIVE' | 'INACTIVE';
};

const MARKER_ICON = L.divIcon({
  className: '',
  html: '<div style="width:20px;height:20px;border-radius:9999px;background:#176b45;border:3px solid #ffffff;box-shadow:0 1px 5px rgba(0,0,0,0.45)"></div>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

const MapResizer = () => {
  const map = useMap();

  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize(), 50);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [map]);

  return null;
};

const MapClickHandler = ({
  onSelect,
}: {
  onSelect: (latitude: number, longitude: number) => void;
}) => {
  useMapEvents({
    click: ({ latlng }) =>
      onSelect(Number(latlng.lat.toFixed(6)), Number(latlng.lng.toFixed(6))),
  });
  return null;
};

const MapCenterSync = ({ center }: { center: [number, number] }) => {
  const map = useMap();
  useEffect(() => {
    map.setView(center);
  }, [center, map]);
  return null;
};

export const BuildingCalibrationModal = ({
  building,
  onClose,
  onSave,
}: Props) => {
  const [draft, setDraft] = useState<Draft>({
    latitude: String(building.latitude),
    longitude: String(building.longitude),
    geofenceRadius: building.geofenceRadius?.toString() ?? '',
    gpsAccuracyThreshold: building.gpsAccuracyThreshold?.toString() ?? '',
    lecturerValidationRadius:
      building.lecturerValidationRadius?.toString() ?? '',
    verified: building.verified,
    status: building.status,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const latitude = Number(draft.latitude);
  const longitude = Number(draft.longitude);
  const validCoordinates =
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180;
  const position: [number, number] = validCoordinates
    ? [latitude, longitude]
    : [building.latitude, building.longitude];
  const coordinatesChanged =
    latitude !== building.latitude || longitude !== building.longitude;
  const radius = Number(draft.geofenceRadius);
  const hasRadius = Number.isFinite(radius) && radius > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSaving, onClose]);

  const selectPosition = (nextLatitude: number, nextLongitude: number) => {
    setDraft((current) => ({
      ...current,
      latitude: nextLatitude.toFixed(6),
      longitude: nextLongitude.toFixed(6),
      verified: false,
    }));
    setGpsAccuracy(null);
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Trình duyệt này không hỗ trợ lấy vị trí GPS.');
      return;
    }

    setIsLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        selectPosition(coords.latitude, coords.longitude);
        setGpsAccuracy(Math.round(coords.accuracy));
        setIsLocating(false);
      },
      (locationError) => {
        setError(
          locationError.code === locationError.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền vị trí cho trình duyệt.'
            : locationError.code === locationError.POSITION_UNAVAILABLE
              ? 'Không xác định được vị trí hiện tại. Hãy chọn trực tiếp trên bản đồ.'
              : 'Lấy vị trí quá thời gian chờ. Hãy chọn trực tiếp trên bản đồ.',
        );
        setIsLocating(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  };

  const updateDraft = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const parseOptionalPositive = (value: string, label: string) => {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`${label} phải là số lớn hơn 0.`);
    }
    return parsed;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!validCoordinates) {
      setError('Latitude/longitude không hợp lệ.');
      return;
    }

    try {
      const geofenceRadius = parseOptionalPositive(
        draft.geofenceRadius,
        'Radius điểm danh',
      );
      const gpsAccuracyThreshold = parseOptionalPositive(
        draft.gpsAccuracyThreshold,
        'Sai số GPS tối đa',
      );
      const lecturerValidationRadius = parseOptionalPositive(
        draft.lecturerValidationRadius,
        'Radius GV',
      );
      const verified = coordinatesChanged ? false : draft.verified;
      if (verified && (!geofenceRadius || !gpsAccuracyThreshold)) {
        setError('Cần cấu hình radius và ngưỡng sai số GPS trước khi xác minh.');
        return;
      }

      setIsSaving(true);
      await onSave(building.id, {
        latitude,
        longitude,
        ...(geofenceRadius !== undefined ? { geofenceRadius } : {}),
        ...(gpsAccuracyThreshold !== undefined ? { gpsAccuracyThreshold } : {}),
        ...(lecturerValidationRadius !== undefined
          ? { lecturerValidationRadius }
          : {}),
        verified,
        status: draft.status,
      });
      onClose();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'Không lưu được cấu hình địa điểm.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="building-calibration-title"
      onClick={() => !isSaving && onClose()}
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2
              id="building-calibration-title"
              className="text-lg font-bold text-slate-950"
            >
              Hiệu chuẩn cấu hình tòa nhà — {building.code}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {building.campus.name} · {building.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
            aria-label="Đóng hiệu chuẩn"
          >
            <MdClose aria-hidden="true" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
          <div className="flex min-h-[360px] flex-col">
            <div className="relative min-h-[320px] flex-1 overflow-hidden rounded-xl border border-slate-200">
              <MapContainer
                center={position}
                zoom={18}
                scrollWheelZoom
                className="z-0 h-full min-h-[320px] w-full"
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <MapResizer />
                <MapCenterSync center={position} />
                <MapClickHandler
                  onSelect={(nextLatitude, nextLongitude) =>
                    selectPosition(nextLatitude, nextLongitude)
                  }
                />
                {hasRadius && (
                  <Circle
                    center={position}
                    radius={radius}
                    pathOptions={{
                      color: '#176b45',
                      fillColor: '#34a66b',
                      fillOpacity: 0.18,
                    }}
                  />
                )}
                <Marker
                  position={position}
                  draggable
                  icon={MARKER_ICON}
                  eventHandlers={{
                    dragend: (event) => {
                      const point = (event.target as L.Marker).getLatLng();
                      selectPosition(
                        Number(point.lat.toFixed(6)),
                        Number(point.lng.toFixed(6)),
                      );
                    },
                  }}
                />
              </MapContainer>
              <button
                type="button"
                onClick={useCurrentLocation}
                disabled={isLocating || isSaving}
                className="absolute bottom-3 left-3 z-[500] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-800 shadow-md backdrop-blur disabled:opacity-60"
              >
                <MdMyLocation aria-hidden="true" />
                {isLocating ? 'Đang lấy GPS…' : 'Lấy GPS hiện tại'}
              </button>
            </div>
            <p className="mt-2 text-center text-xs text-slate-500">
              Nhấn bản đồ hoặc kéo ghim để chọn tọa độ tòa nhà.
              {gpsAccuracy !== null &&
                ` GPS báo sai số khoảng ±${gpsAccuracy} m; hãy kiểm tra lại vị trí.`}
            </p>
          </div>

          <div className="space-y-4">
            {coordinatesChanged && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Đổi tọa độ sẽ tự động chuyển tòa nhà về trạng thái{' '}
                <strong>Chưa xác minh</strong>. Cần field test lại trước khi sử
                dụng.
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
              >
                {error}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600">
                Latitude (Vĩ độ)
                <input
                  required
                  type="number"
                  min="-90"
                  max="90"
                  step="any"
                  value={draft.latitude}
                  onChange={(event) =>
                    updateDraft('latitude', event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Longitude (Kinh độ)
                <input
                  required
                  type="number"
                  min="-180"
                  max="180"
                  step="any"
                  value={draft.longitude}
                  onChange={(event) =>
                    updateDraft('longitude', event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-slate-600">
                Radius điểm danh (m)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={draft.geofenceRadius}
                  onChange={(event) =>
                    updateDraft('geofenceRadius', event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Sai số GPS tối đa (m)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={draft.gpsAccuracyThreshold}
                  onChange={(event) =>
                    updateDraft('gpsAccuracyThreshold', event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Radius GV (m, tùy chọn)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={draft.lecturerValidationRadius}
                  onChange={(event) =>
                    updateDraft('lecturerValidationRadius', event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
            </div>
            <p className="text-xs text-slate-500">
              Radius và ngưỡng sai số GPS phải là số lớn hơn 0.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600">
                Trạng thái hoạt động
                <select
                  value={draft.status}
                  onChange={(event) =>
                    updateDraft(
                      'status',
                      event.target.value as Draft['status'],
                    )
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="ACTIVE">Đang hoạt động (ACTIVE)</option>
                  <option value="INACTIVE">Tạm ngưng (INACTIVE)</option>
                </select>
              </label>
              <label className="flex items-center gap-3 self-end rounded-lg border border-slate-200 bg-slate-50 p-3">
                <input
                  type="checkbox"
                  checked={draft.verified && !coordinatesChanged}
                  disabled={coordinatesChanged}
                  onChange={(event) =>
                    updateDraft('verified', event.target.checked)
                  }
                  className="h-4 w-4 accent-emerald-700"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-800">
                    Đánh dấu đã xác minh thực địa
                  </span>
                  <span className="block text-xs text-slate-500">
                    Chỉ bật sau khi đã kiểm tra tọa độ và bán kính.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {isSaving ? 'Đang lưu…' : 'Lưu hiệu chuẩn'}
          </button>
        </footer>
      </form>
    </div>
  );
};
