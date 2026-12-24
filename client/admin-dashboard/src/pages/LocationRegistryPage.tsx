import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { MdAdd, MdSearch } from 'react-icons/md';
import DashboardSidebar from '../components/DashboardSidebar';
import { BuildingCalibrationModal } from '../components/BuildingCalibrationModal';
import { BuildingCoordinatePickerModal } from '../components/BuildingCoordinatePickerModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { Pagination } from '../components/Pagination';
import { locationRegistryApi } from '../api/location-registry.api';
import type {
  LocationRegistryBuilding,
  LocationRegistryCampus,
  LocationRegistryRoom,
  UpdateLocationRegistryBuilding,
} from '../api/location-registry.api';
import { useAuth } from '../hooks/useAuth';

const PAGE_SIZE = 10;
const DEFAULT_CAMPUS_MAP_CENTER: [number, number] = [11.956, 108.445];

const normalizeSearchText = (value: string) =>
  value
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

const matchesSearch = (
  query: string,
  values: Array<string | null | undefined>,
) => {
  const normalizedQuery = normalizeSearchText(query.trim());
  return (
    !normalizedQuery ||
    values.some((value) =>
      normalizeSearchText(value ?? '').includes(normalizedQuery),
    )
  );
};

const fetchRegistryData = () =>
  Promise.all([
    locationRegistryApi.listCampuses(),
    locationRegistryApi.listBuildings(true),
    locationRegistryApi.listRooms(true),
  ]);

const StatusBadge = ({
  status,
}: {
  status: 'ACTIVE' | 'INACTIVE';
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
      status === 'ACTIVE'
        ? 'bg-emerald-100 text-emerald-800'
        : 'bg-slate-100 text-slate-600'
    }`}
  >
    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
    {status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm ngưng'}
  </span>
);

const LocationRegistryPage = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [campuses, setCampuses] = useState<LocationRegistryCampus[]>([]);
  const [buildings, setBuildings] = useState<LocationRegistryBuilding[]>([]);
  const [rooms, setRooms] = useState<LocationRegistryRoom[]>([]);
  const [activeTab, setActiveTab] = useState<'buildings' | 'rooms'>(
    'buildings',
  );
  const [buildingSearch, setBuildingSearch] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [buildingStatusFilter, setBuildingStatusFilter] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [roomBuildingFilter, setRoomBuildingFilter] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState('');
  const [buildingPage, setBuildingPage] = useState(1);
  const [roomPage, setRoomPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isBuildingCreateOpen, setIsBuildingCreateOpen] = useState(false);
  const [isCreatingBuilding, setIsCreatingBuilding] = useState(false);
  const [newBuildingCampusId, setNewBuildingCampusId] = useState('');
  const [newBuildingCode, setNewBuildingCode] = useState('');
  const [newBuildingName, setNewBuildingName] = useState('');
  const [newBuildingLatitude, setNewBuildingLatitude] = useState('');
  const [newBuildingLongitude, setNewBuildingLongitude] = useState('');
  const [isCoordinatePickerOpen, setIsCoordinatePickerOpen] = useState(false);
  const [coordinatePickerPosition, setCoordinatePickerPosition] =
    useState<[number, number]>(DEFAULT_CAMPUS_MAP_CENTER);
  const [coordinatePickerInitiallySelected, setCoordinatePickerInitiallySelected] =
    useState(false);
  const [calibratingBuilding, setCalibratingBuilding] =
    useState<LocationRegistryBuilding | null>(null);

  const [isRoomEditorOpen, setIsRoomEditorOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<LocationRegistryRoom | null>(
    null,
  );
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomFloor, setRoomFloor] = useState('');
  const [roomBuildingId, setRoomBuildingId] = useState(0);
  const [roomStatus, setRoomStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [isSavingRoom, setIsSavingRoom] = useState(false);
  const [deletingBuilding, setDeletingBuilding] =
    useState<LocationRegistryBuilding | null>(null);
  const [deletingRoom, setDeletingRoom] =
    useState<LocationRegistryRoom | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirmDeleteBuilding = async () => {
    if (!deletingBuilding) return;
    setIsDeleting(true);
    try {
      await locationRegistryApi.deleteBuilding(deletingBuilding.id);
      toast.success(`Đã xóa tòa nhà ${deletingBuilding.code}.`);
      setDeletingBuilding(null);
      await loadRegistry();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể xóa tòa nhà.',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmDeleteRoom = async () => {
    if (!deletingRoom) return;
    setIsDeleting(true);
    try {
      await locationRegistryApi.deleteRoom(deletingRoom.id);
      toast.success(`Đã xóa phòng học ${deletingRoom.code}.`);
      setDeletingRoom(null);
      await loadRegistry();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể xóa phòng học.',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const loadRegistry = async () => {
    try {
      const [campusData, buildingData, roomData] = await fetchRegistryData();
      setError(null);
      setCampuses(campusData);
      setBuildings(buildingData);
      setRooms(roomData);
      setNewBuildingCampusId((current) =>
        current || (campusData.length === 1 ? String(campusData[0].id) : ''),
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Không tải được Location Registry.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const refreshRegistry = () => {
    setIsLoading(true);
    void loadRegistry();
  };

  useEffect(() => {
    let active = true;
    void fetchRegistryData()
      .then(([campusData, buildingData, roomData]) => {
        if (!active) return;
        setError(null);
        setCampuses(campusData);
        setBuildings(buildingData);
        setRooms(roomData);
        setNewBuildingCampusId((current) =>
          current || (campusData.length === 1 ? String(campusData[0].id) : ''),
        );
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Không tải được Location Registry.',
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const buildingCount = buildings.length;
  const verifiedBuildingCount = buildings.filter(
    (building) => building.verified,
  ).length;
  const unverifiedBuildingCount = buildingCount - verifiedBuildingCount;

  const filteredBuildings = useMemo(
    () =>
      buildings.filter(
        (building) =>
          matchesSearch(buildingSearch, [
            building.code,
            building.name,
            building.type,
            building.campus.code,
            building.campus.name,
          ]) &&
          (!campusFilter || building.campus.code === campusFilter) &&
          (!buildingStatusFilter ||
            building.status === buildingStatusFilter) &&
          (!verificationFilter ||
            String(building.verified) === verificationFilter),
      ),
    [
      buildingSearch,
      buildingStatusFilter,
      buildings,
      campusFilter,
      verificationFilter,
    ],
  );

  const filteredRooms = useMemo(
    () =>
      rooms
        .filter(
          (room) =>
            matchesSearch(roomSearch, [
              room.code,
              room.name,
              room.floor,
              room.status,
              room.building?.code,
              room.building?.name,
            ]) &&
            (!roomBuildingFilter ||
              String(room.building?.id ?? '') === roomBuildingFilter) &&
            (!roomStatusFilter || room.status === roomStatusFilter),
        )
        .sort((first, second) =>
          first.code.localeCompare(second.code, 'vi', {
            numeric: true,
            sensitivity: 'base',
          }),
        ),
    [roomBuildingFilter, roomSearch, roomStatusFilter, rooms],
  );

  const totalBuildingPages = Math.max(
    1,
    Math.ceil(filteredBuildings.length / PAGE_SIZE),
  );
  const totalRoomPages = Math.max(1, Math.ceil(filteredRooms.length / PAGE_SIZE));
  const visibleBuildings = filteredBuildings.slice(
    (buildingPage - 1) * PAGE_SIZE,
    buildingPage * PAGE_SIZE,
  );
  const visibleRooms = filteredRooms.slice(
    (roomPage - 1) * PAGE_SIZE,
    roomPage * PAGE_SIZE,
  );

  const openCoordinatePicker = () => {
    const latitude = Number(newBuildingLatitude);
    const longitude = Number(newBuildingLongitude);
    const hasCoordinates =
      newBuildingLatitude.trim() !== '' &&
      newBuildingLongitude.trim() !== '' &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180;

    if (hasCoordinates) {
      setCoordinatePickerPosition([latitude, longitude]);
      setCoordinatePickerInitiallySelected(true);
    } else {
      const campus = campuses.find(
        (item) => String(item.id) === newBuildingCampusId,
      );
      const campusBuildings = buildings.filter(
        (building) => building.campus.code === campus?.code,
      );
      setCoordinatePickerPosition(
        campusBuildings.length
          ? [
              campusBuildings.reduce((sum, item) => sum + item.latitude, 0) /
                campusBuildings.length,
              campusBuildings.reduce((sum, item) => sum + item.longitude, 0) /
                campusBuildings.length,
            ]
          : DEFAULT_CAMPUS_MAP_CENTER,
      );
      setCoordinatePickerInitiallySelected(false);
    }
    setIsCoordinatePickerOpen(true);
  };

  const createBuilding = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) return;

    const campusId = Number(newBuildingCampusId);
    const latitude = Number(newBuildingLatitude);
    const longitude = Number(newBuildingLongitude);
    if (
      !Number.isInteger(campusId) ||
      campusId <= 0 ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      toast.error('Chọn khuôn viên và nhập tọa độ latitude/longitude hợp lệ.');
      return;
    }

    try {
      setIsCreatingBuilding(true);
      await locationRegistryApi.createBuilding({
        campusId,
        code: newBuildingCode.trim(),
        name: newBuildingName.trim(),
        latitude,
        longitude,
      });
      setNewBuildingCode('');
      setNewBuildingName('');
      setNewBuildingLatitude('');
      setNewBuildingLongitude('');
      setIsBuildingCreateOpen(false);
      await loadRegistry();
      toast.success(
        'Đã đăng ký tòa nhà; cần field test trước khi cấu hình radius/accuracy.',
      );
    } catch (createError) {
      toast.error(
        createError instanceof Error
          ? createError.message
          : 'Không đăng ký được tòa nhà.',
      );
    } finally {
      setIsCreatingBuilding(false);
    }
  };

  const saveBuilding = async (
    buildingId: number,
    update: UpdateLocationRegistryBuilding,
  ) => {
    const original = buildings.find((item) => item.id === buildingId);
    await locationRegistryApi.updateBuilding(buildingId, update);
    await loadRegistry();
    toast.success(
      original &&
        (update.latitude !== original.latitude ||
          update.longitude !== original.longitude)
        ? 'Đã lưu tọa độ. Tòa nhà chuyển về Chưa xác minh; cần field test lại.'
        : 'Đã lưu cấu hình và audit log.',
    );
  };

  const openCreateRoom = () => {
    setEditingRoom(null);
    setRoomCode('');
    setRoomName('');
    setRoomFloor('');
    setRoomStatus('ACTIVE');
    const firstActiveBuilding = buildings.find(
      (building) =>
        building.type === 'BUILDING' && building.status === 'ACTIVE',
    );
    setRoomBuildingId(firstActiveBuilding?.id ?? 0);
    setIsRoomEditorOpen(true);
  };

  const openEditRoom = (room: LocationRegistryRoom) => {
    setEditingRoom(room);
    setRoomCode(room.code);
    setRoomName(room.name);
    setRoomFloor(room.floor ?? '');
    setRoomStatus(room.status);
    setRoomBuildingId(room.building?.id ?? 0);
    setIsRoomEditorOpen(true);
  };

  const saveRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) return;

    const floor = roomFloor.trim();
    if (floor && !/^-?\d+$/.test(floor)) {
      toast.error('Tầng chỉ được nhập số nguyên hoặc để trống.');
      return;
    }
    if (!editingRoom && roomBuildingId <= 0) {
      toast.error('Chọn tòa nhà cho phòng học.');
      return;
    }

    try {
      setIsSavingRoom(true);
      if (editingRoom) {
        await locationRegistryApi.updateRoom(editingRoom.id, {
          ...(roomBuildingId > 0 &&
          roomBuildingId !== editingRoom.building?.id
            ? { buildingId: roomBuildingId }
            : {}),
          floor: floor || null,
          status: roomStatus,
        });
      } else {
        await locationRegistryApi.createRoom({
          code: roomCode.trim(),
          name: roomName.trim(),
          buildingId: roomBuildingId,
          ...(floor ? { floor } : {}),
        });
      }
      setIsRoomEditorOpen(false);
      await loadRegistry();
      toast.success(
        editingRoom ? 'Đã cập nhật phòng học.' : 'Đã tạo phòng học.',
      );
    } catch (roomError) {
      toast.error(
        roomError instanceof Error
          ? roomError.message
          : 'Không lưu được phòng học.',
      );
    } finally {
      setIsSavingRoom(false);
    }
  };

  const selectedRoomBuilding = buildings.find(
    (building) => building.id === roomBuildingId,
  );

  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-900">
      <DashboardSidebar
        user={user}
        onLogout={() => {
          logout();
          navigate('/login', { replace: true });
        }}
      />
      <main className="min-w-0 flex-1 overflow-y-auto p-4 md:p-7">
        <div className="mx-auto w-full max-w-[1600px] space-y-5">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-950">
                Location Registry
              </h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-600">
                Quản lý dữ liệu khuôn viên, tòa nhà và phòng học làm căn cứ xác
                minh vị trí điểm danh.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={openCreateRoom}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                  >
                    <MdAdd aria-hidden="true" />
                    Thêm phòng học
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBuildingCreateOpen(true)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-800 px-3 text-sm font-semibold text-white hover:bg-emerald-900"
                  >
                    <MdAdd aria-hidden="true" />
                    Đăng ký tòa nhà
                  </button>
                </>
              )}
            </div>
          </header>

          {!isAdmin && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Bạn có quyền xem registry; chỉ admin mới được thay đổi dữ liệu
              hoặc hiệu chuẩn địa điểm.
            </p>
          )}
          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={refreshRegistry}
                className="shrink-0 font-semibold underline"
              >
                Thử lại
              </button>
            </div>
          )}

          <section
            aria-label="Thống kê Location Registry"
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            {[
              {
                label: 'Tổng tòa nhà',
                value: buildingCount,
                detail: 'Khuôn viên & địa điểm',
                valueClass: 'text-slate-950',
              },
              {
                label: 'Đã xác minh',
                value: verifiedBuildingCount,
                detail: 'Sẵn sàng điểm danh',
                valueClass: 'text-emerald-700',
              },
              {
                label: 'Chưa xác minh',
                value: unverifiedBuildingCount,
                detail: 'Cần đo đạc & hiệu chuẩn',
                valueClass: 'text-amber-700',
              },
              {
                label: 'Tổng phòng học',
                value: rooms.length,
                detail: 'Liên kết với tòa nhà',
                valueClass: 'text-slate-700',
              },
            ].map((item) => (
              <article
                key={item.label}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {item.label}
                </p>
                <p
                  className={`mt-1 text-3xl font-bold tabular-nums ${item.valueClass}`}
                >
                  {item.value.toLocaleString('vi-VN')}
                </p>
                <p className="mt-1 text-xs text-slate-500">{item.detail}</p>
              </article>
            ))}
          </section>

          <div
            role="tablist"
            aria-label="Danh mục Location Registry"
            className="flex border-b border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'buildings'}
              onClick={() => setActiveTab('buildings')}
              className={`border-b-2 px-4 py-3 text-sm font-semibold ${
                activeTab === 'buildings'
                  ? 'border-emerald-700 text-emerald-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Tòa nhà ({buildingCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rooms'}
              onClick={() => setActiveTab('rooms')}
              className={`border-b-2 px-4 py-3 text-sm font-semibold ${
                activeTab === 'rooms'
                  ? 'border-emerald-700 text-emerald-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Phòng học ({rooms.length})
            </button>
          </div>

          {activeTab === 'buildings' ? (
            <section
              role="tabpanel"
              aria-label="Danh sách tòa nhà"
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-4">
                <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
                  <span className="sr-only">Tìm tòa nhà</span>
                  <MdSearch
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
                  />
                  <input
                    type="search"
                    value={buildingSearch}
                    onChange={(event) => {
                      setBuildingSearch(event.target.value);
                      setBuildingPage(1);
                    }}
                    placeholder="Tìm mã, tên tòa nhà, khuôn viên…"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </label>
                <select
                  aria-label="Lọc theo khuôn viên"
                  value={campusFilter}
                  onChange={(event) => {
                    setCampusFilter(event.target.value);
                    setBuildingPage(1);
                  }}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Khuôn viên: Tất cả</option>
                  {campuses.map((campus) => (
                    <option key={campus.id} value={campus.code}>
                      {campus.code.toUpperCase() === campus.name.toUpperCase()
                        ? campus.name
                        : `${campus.code} — ${campus.name}`}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Lọc trạng thái tòa nhà"
                  value={buildingStatusFilter}
                  onChange={(event) => {
                    setBuildingStatusFilter(event.target.value);
                    setBuildingPage(1);
                  }}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Trạng thái: Tất cả</option>
                  <option value="ACTIVE">Đang hoạt động</option>
                  <option value="INACTIVE">Tạm ngưng</option>
                </select>
                <select
                  aria-label="Lọc trạng thái xác minh"
                  value={verificationFilter}
                  onChange={(event) => {
                    setVerificationFilter(event.target.value);
                    setBuildingPage(1);
                  }}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Xác minh: Tất cả</option>
                  <option value="true">Đã xác minh</option>
                  <option value="false">Chưa xác minh</option>
                </select>
                <p className="ml-auto text-xs text-slate-500">
                  Hiển thị {filteredBuildings.length} / {buildingCount} địa điểm
                </p>
              </div>

              <div className="max-h-[680px] overflow-auto">
                <table className="w-full min-w-[1040px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Tòa nhà &amp; khuôn viên</th>
                      <th className="px-4 py-3">Tọa độ &amp; bản đồ</th>
                      <th className="px-4 py-3">Cấu hình bán kính</th>
                      <th className="px-4 py-3">Trạng thái &amp; xác minh</th>
                      <th className="px-4 py-3 text-center">Phòng</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleBuildings.map((building) => (
                      <tr key={building.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <strong className="font-semibold text-slate-900">
                            {building.code}
                          </strong>
                          <p className="mt-0.5 text-sm text-slate-700">
                            {building.name}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {building.campus.name} · {building.type}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-mono text-xs text-slate-700">
                            {building.latitude.toFixed(6)},{' '}
                            {building.longitude.toFixed(6)}
                          </span>
                          <a
                            href={`https://www.google.com/maps?q=${building.latitude},${building.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 block text-xs font-medium text-emerald-700 hover:underline"
                          >
                            Mở bản đồ
                          </a>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {building.geofenceRadius !== null &&
                          building.gpsAccuracyThreshold !== null ? (
                            <span className="whitespace-nowrap">
                              Radius: {building.geofenceRadius} m · Acc:{' '}
                              {building.gpsAccuracyThreshold} m · GV:{' '}
                              {building.lecturerValidationRadius ?? '—'} m
                            </span>
                          ) : (
                            <span className="font-medium text-rose-700">
                              Chưa cấu hình radius &amp; accuracy
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <StatusBadge status={building.status} />
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                                building.verified
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {building.verified
                                ? '✓ Đã xác minh'
                                : '⚠ Chưa xác minh'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                          {building.roomCount}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isAdmin ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setCalibratingBuilding(building)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-emerald-700 hover:text-emerald-800"
                              >
                                Hiệu chuẩn
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingBuilding(building)}
                                className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:border-rose-400 hover:bg-rose-50"
                              >
                                Xóa
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Chỉ xem</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!isLoading && visibleBuildings.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="p-8 text-center text-sm text-slate-500"
                        >
                          {buildings.length === 0
                            ? 'Không có dữ liệu registry.'
                            : 'Không tìm thấy tòa nhà phù hợp.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {isLoading && (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Đang tải registry…
                  </p>
                )}
              </div>
              <Pagination
                currentPage={buildingPage}
                totalPages={totalBuildingPages}
                totalItems={filteredBuildings.length}
                pageSize={PAGE_SIZE}
                onPageChange={setBuildingPage}
                className="border-t border-slate-100 px-4"
              />
            </section>
          ) : (
            <section
              role="tabpanel"
              aria-label="Danh sách phòng học"
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-4">
                <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
                  <span className="sr-only">Tìm phòng học</span>
                  <MdSearch
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
                  />
                  <input
                    type="search"
                    value={roomSearch}
                    onChange={(event) => {
                      setRoomSearch(event.target.value);
                      setRoomPage(1);
                    }}
                    placeholder="Tìm mã phòng, tầng hoặc tòa nhà…"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </label>
                <select
                  aria-label="Lọc theo tòa nhà"
                  value={roomBuildingFilter}
                  onChange={(event) => {
                    setRoomBuildingFilter(event.target.value);
                    setRoomPage(1);
                  }}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Tòa nhà: Tất cả</option>
                  {buildings
                    .filter((building) => building.type === 'BUILDING')
                    .map((building) => (
                      <option key={building.id} value={building.id}>
                        {building.code} — {building.name}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="Lọc trạng thái phòng học"
                  value={roomStatusFilter}
                  onChange={(event) => {
                    setRoomStatusFilter(event.target.value);
                    setRoomPage(1);
                  }}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Trạng thái: Tất cả</option>
                  <option value="ACTIVE">Đang hoạt động</option>
                  <option value="INACTIVE">Tạm ngưng</option>
                </select>
                <p className="ml-auto text-xs text-slate-500">
                  Hiển thị {filteredRooms.length} / {rooms.length} phòng
                </p>
              </div>

              <div className="max-h-[680px] overflow-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Phòng học</th>
                      <th className="px-4 py-3">Tầng</th>
                      <th className="px-4 py-3">Tòa nhà</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRooms.map((room) => (
                      <tr key={room.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <strong className="font-semibold text-slate-900">
                            {room.code}
                          </strong>
                          {room.name !== room.code && (
                            <span className="ml-1 text-slate-600">
                              · {room.name}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {room.floor ?? '—'}
                        </td>
                        <td className="px-4 py-3">
                          {room.building ? (
                            <span className="text-slate-700">
                              {room.building.code} · {room.building.name}
                            </span>
                          ) : (
                            <span className="text-amber-700">Chưa liên kết</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={room.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isAdmin ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditRoom(room)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-emerald-700 hover:text-emerald-800"
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingRoom(room)}
                                className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:border-rose-400 hover:bg-rose-50"
                              >
                                Xóa
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Chỉ xem</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!isLoading && visibleRooms.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="p-8 text-center text-sm text-slate-500"
                        >
                          {rooms.length === 0
                            ? 'Chưa có dữ liệu phòng học.'
                            : 'Không tìm thấy phòng phù hợp.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {isLoading && (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Đang tải danh sách phòng…
                  </p>
                )}
              </div>
              <Pagination
                currentPage={roomPage}
                totalPages={totalRoomPages}
                totalItems={filteredRooms.length}
                pageSize={PAGE_SIZE}
                onPageChange={setRoomPage}
                className="border-t border-slate-100 px-4"
              />
            </section>
          )}
        </div>
      </main>

      {isBuildingCreateOpen && (
        <div
          className="fixed inset-0 z-[800] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"
          onClick={() => !isCreatingBuilding && setIsBuildingCreateOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-building-title"
            onClick={(event) => event.stopPropagation()}
            className="my-auto w-full max-w-3xl rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="mb-4">
              <h2
                id="create-building-title"
                className="text-lg font-bold text-slate-950"
              >
                Đăng ký tòa nhà
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Tòa nhà mới chưa được xác minh. Chỉ nhập radius và ngưỡng
                accuracy sau field test.
              </p>
            </div>
            <form
              onSubmit={(event) => void createBuilding(event)}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Khuôn viên
                <select
                  required
                  value={newBuildingCampusId}
                  onChange={(event) =>
                    setNewBuildingCampusId(event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                >
                  <option value="">Chọn khuôn viên</option>
                  {campuses.map((campus) => (
                    <option key={campus.id} value={campus.id}>
                      {campus.code.toUpperCase() === campus.name.toUpperCase()
                        ? campus.name
                        : `${campus.code} — ${campus.name}`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Mã tòa nhà
                <input
                  required
                  maxLength={50}
                  value={newBuildingCode}
                  onChange={(event) => setNewBuildingCode(event.target.value)}
                  placeholder="Ví dụ A33"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3"
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Tên tòa nhà
                <input
                  required
                  maxLength={150}
                  value={newBuildingName}
                  onChange={(event) => setNewBuildingName(event.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3"
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Latitude
                <input
                  required
                  type="number"
                  min="-90"
                  max="90"
                  step="any"
                  value={newBuildingLatitude}
                  onChange={(event) =>
                    setNewBuildingLatitude(event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3"
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Longitude
                <input
                  required
                  type="number"
                  min="-180"
                  max="180"
                  step="any"
                  value={newBuildingLongitude}
                  onChange={(event) =>
                    setNewBuildingLongitude(event.target.value)
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3"
                />
              </label>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={openCoordinatePicker}
                  className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  Chọn tọa độ trên bản đồ / Lấy GPS hiện tại
                </button>
                <p className="mt-1.5 text-xs text-slate-500">
                  Có thể chọn/kéo ghim trên bản đồ hoặc dùng GPS của trình
                  duyệt để điền tọa độ.
                </p>
              </div>
              {campuses.length === 0 && (
                <p className="text-sm text-amber-800 sm:col-span-2">
                  Chưa có khuôn viên để chọn; cần tạo dữ liệu khuôn viên trước.
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setIsBuildingCreateOpen(false)}
                  disabled={isCreatingBuilding}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isCreatingBuilding || campuses.length === 0}
                  className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
                >
                  {isCreatingBuilding ? 'Đang đăng ký…' : 'Đăng ký tọa độ'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {isCoordinatePickerOpen && (
        <BuildingCoordinatePickerModal
          initialPosition={coordinatePickerPosition}
          initiallySelected={coordinatePickerInitiallySelected}
          onCancel={() => setIsCoordinatePickerOpen(false)}
          onConfirm={({ latitude, longitude }) => {
            setNewBuildingLatitude(latitude.toFixed(6));
            setNewBuildingLongitude(longitude.toFixed(6));
            setIsCoordinatePickerOpen(false);
          }}
        />
      )}

      {calibratingBuilding && isAdmin && (
        <BuildingCalibrationModal
          key={calibratingBuilding.id}
          building={calibratingBuilding}
          onClose={() => setCalibratingBuilding(null)}
          onSave={async (buildingId, update) => {
            await saveBuilding(buildingId, update);
          }}
        />
      )}

      {isRoomEditorOpen && isAdmin && (
        <div
          className="fixed inset-0 z-[800] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"
          onClick={() => !isSavingRoom && setIsRoomEditorOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-editor-title"
            onClick={(event) => event.stopPropagation()}
            className="my-auto w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl"
          >
            <h2
              id="room-editor-title"
              className="text-lg font-bold text-slate-950"
            >
              {editingRoom ? `Sửa phòng ${editingRoom.code}` : 'Thêm phòng học'}
            </h2>
            <form
              onSubmit={(event) => void saveRoom(event)}
              className="mt-4 grid gap-3 sm:grid-cols-2"
            >
              <label className="text-sm font-medium text-slate-700">
                Mã phòng
                <input
                  required
                  maxLength={50}
                  readOnly={Boolean(editingRoom)}
                  value={roomCode}
                  onChange={(event) => setRoomCode(event.target.value)}
                  placeholder="Ví dụ A24-202"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 read-only:bg-slate-50"
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Tên phòng
                <input
                  required
                  maxLength={100}
                  readOnly={Boolean(editingRoom)}
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 read-only:bg-slate-50"
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Tầng (tùy chọn)
                <input
                  type="number"
                  step="1"
                  value={roomFloor}
                  onChange={(event) => setRoomFloor(event.target.value)}
                  placeholder="—"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3"
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Tòa nhà
                <select
                  required={!editingRoom}
                  value={roomBuildingId}
                  onChange={(event) => {
                    const buildingId = Number(event.target.value);
                    setRoomBuildingId(buildingId);
                    const building = buildings.find(
                      (item) => item.id === buildingId,
                    );
                    if (building?.status === 'INACTIVE') {
                      setRoomStatus('INACTIVE');
                    }
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                >
                  <option value={0}>
                    {editingRoom?.building ? 'Giữ tòa nhà hiện tại' : 'Chọn tòa nhà'}
                  </option>
                  {buildings
                    .filter((building) => building.type === 'BUILDING')
                    .map((building) => (
                      <option key={building.id} value={building.id}>
                        {building.code} — {building.name}
                        {building.status === 'INACTIVE' ? ' (Tạm ngưng)' : ''}
                      </option>
                    ))}
                  {editingRoom?.building?.type === 'FACILITY' && (
                    <option value={editingRoom.building.id}>
                      {editingRoom.building.code} — {editingRoom.building.name}
                    </option>
                  )}
                </select>
              </label>
              {selectedRoomBuilding?.status === 'INACTIVE' && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
                  {editingRoom
                    ? 'Tòa nhà đang tạm ngưng; phòng không thể được chuyển sang trạng thái hoạt động.'
                    : 'Tòa nhà đang tạm ngưng; phòng mới sẽ được tạo ở trạng thái không hoạt động.'}
                </p>
              )}
              {editingRoom && (
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                  Trạng thái phòng
                  <select
                    value={roomStatus}
                    onChange={(event) =>
                      setRoomStatus(
                        event.target.value as 'ACTIVE' | 'INACTIVE',
                      )
                    }
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                  >
                    <option
                      value="ACTIVE"
                      disabled={selectedRoomBuilding?.status === 'INACTIVE'}
                    >
                      Đang hoạt động
                    </option>
                    <option value="INACTIVE">Tạm ngưng</option>
                  </select>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setIsRoomEditorOpen(false)}
                  disabled={isSavingRoom}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingRoom}
                  className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
                >
                  {isSavingRoom ? 'Đang lưu…' : 'Lưu phòng học'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <ConfirmModal
        isOpen={deletingBuilding !== null}
        title={
          deletingBuilding ? `Xóa tòa nhà ${deletingBuilding.code}?` : 'Xóa tòa nhà?'
        }
        message={
          deletingBuilding
            ? `Bạn có chắc muốn xóa tòa nhà "${deletingBuilding.name}" (${deletingBuilding.code})? Chỉ xóa được khi tòa nhà chưa có phòng học hoặc phiên điểm danh nào gắn vào.`
            : ''
        }
        confirmText="Xóa tòa nhà"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={() => void handleConfirmDeleteBuilding()}
        onClose={() => !isDeleting && setDeletingBuilding(null)}
      />

      <ConfirmModal
        isOpen={deletingRoom !== null}
        title={deletingRoom ? `Xóa phòng học ${deletingRoom.code}?` : 'Xóa phòng học?'}
        message={
          deletingRoom
            ? `Bạn có chắc muốn xóa phòng học "${deletingRoom.name}" (${deletingRoom.code})? Chỉ xóa được khi phòng chưa gắn với lớp học phần, ca học hoặc phiên điểm danh nào.`
            : ''
        }
        confirmText="Xóa phòng học"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={() => void handleConfirmDeleteRoom()}
        onClose={() => !isDeleting && setDeletingRoom(null)}
      />
    </div>
  );
};

export default LocationRegistryPage;
