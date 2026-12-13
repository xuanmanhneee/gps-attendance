import { useEffect, useState } from 'react';
import L from 'leaflet';
import { MdClose, MdMyLocation } from 'react-icons/md';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

type Props = {
  initialPosition: [number, number];
  initiallySelected: boolean;
  onCancel: () => void;
  onConfirm: (position: { latitude: number; longitude: number }) => void;
};

const SELECTED_POSITION_ICON = L.divIcon({
  className: '',
  html: '<div style="width:20px;height:20px;border-radius:9999px;background:#2563eb;border:3px solid #ffffff;box-shadow:0 1px 5px rgba(0,0,0,0.45)"></div>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

const roundCoordinate = (value: number) => Number(value.toFixed(6));

const MapClickHandler = ({
  onSelect,
}: {
  onSelect: (position: [number, number]) => void;
}) => {
  useMapEvents({
    click: ({ latlng }) => {
      onSelect([roundCoordinate(latlng.lat), roundCoordinate(latlng.lng)]);
    },
  });

  return null;
};

const RecenterMap = ({ position }: { position: [number, number] }) => {
  const map = useMap();

  useEffect(() => {
    map.setView(position);
  }, [map, position]);

  return null;
};

const MapInvalidator = () => {
  const map = useMap();

  useEffect(() => {
    const timeout = window.setTimeout(() => map.invalidateSize(), 50);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());

    return () => {
      window.clearTimeout(timeout);
      observer.disconnect();
    };
  }, [map]);

  return null;
};

export const BuildingCoordinatePickerModal = ({
  initialPosition,
  initiallySelected,
  onCancel,
  onConfirm,
}: Props) => {
  const [position, setPosition] = useState<[number, number]>(initialPosition);
  const [isSelected, setIsSelected] = useState(initiallySelected);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Trình duyệt này không hỗ trợ lấy vị trí GPS.');
      return;
    }

    setIsLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPosition([
          roundCoordinate(coords.latitude),
          roundCoordinate(coords.longitude),
        ]);
        setGpsAccuracy(Math.round(coords.accuracy));
        setIsSelected(true);
        setIsLocating(false);
      },
      (error) => {
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền vị trí cho trình duyệt.'
            : error.code === error.POSITION_UNAVAILABLE
              ? 'Không xác định được vị trí hiện tại. Hãy chọn trực tiếp trên bản đồ.'
              : 'Lấy vị trí quá thời gian chờ. Hãy chọn trực tiếp trên bản đồ.',
        );
        setIsLocating(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  };

  const selectPosition = (nextPosition: [number, number]) => {
    setPosition(nextPosition);
    setIsSelected(true);
    setGpsAccuracy(null);
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="building-coordinate-picker-title"
    >
      <section
        className="flex h-[min(85vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h2
              id="building-coordinate-picker-title"
              className="text-sm font-bold text-slate-900"
            >
              Chọn tọa độ tòa nhà
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Nhấn trên bản đồ hoặc kéo ghim đến đúng vị trí, sau đó xác nhận.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Đóng bản đồ"
          >
            <MdClose aria-hidden="true" />
          </button>
        </header>

        <div className="relative min-h-0 flex-1">
          <MapContainer
            center={initialPosition}
            zoom={18}
            scrollWheelZoom
            className="z-0 h-full w-full"
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <MapInvalidator />
            <RecenterMap position={position} />
            <MapClickHandler onSelect={selectPosition} />
            <Marker
              position={position}
              draggable
              icon={SELECTED_POSITION_ICON}
              eventHandlers={{
                dragend: (event) => {
                  const { lat, lng } = (event.target as L.Marker).getLatLng();
                  selectPosition([roundCoordinate(lat), roundCoordinate(lng)]);
                },
              }}
            />
          </MapContainer>
          <button
            type="button"
            onClick={useCurrentLocation}
            disabled={isLocating}
            className="absolute right-3 top-3 z-[500] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-800 shadow-md backdrop-blur disabled:cursor-wait disabled:opacity-60"
          >
            <MdMyLocation aria-hidden="true" />
            {isLocating ? 'Đang lấy vị trí…' : 'Dùng vị trí hiện tại'}
          </button>
        </div>

        <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-600">
            <p className="font-mono tabular-nums">
              {position[0].toFixed(6)}, {position[1].toFixed(6)}
            </p>
            {gpsAccuracy !== null && (
              <p className="mt-1 text-amber-700">
                GPS báo sai số khoảng ±{gpsAccuracy} m; hãy kiểm tra lại ghim trên bản đồ.
              </p>
            )}
            {locationError && (
              <p role="alert" className="mt-1 text-rose-700">
                {locationError}
              </p>
            )}
            {!isSelected && !locationError && (
              <p className="mt-1">Chọn vị trí trên bản đồ trước khi xác nhận.</p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!isSelected}
              onClick={() =>
                onConfirm({ latitude: position[0], longitude: position[1] })
              }
              className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Xác nhận tọa độ
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
};
