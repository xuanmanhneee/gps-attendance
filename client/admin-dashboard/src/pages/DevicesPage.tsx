import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { useAuth } from '../hooks/useAuth';
import DashboardSidebar from '../components/DashboardSidebar';
import { Pagination } from '../components/Pagination';
import {
  attendanceSessionsApi,
  type TeachingSectionOption,
} from '../api/attendance-sessions.api';
import { courseSectionsApi } from '../api/course-sections.api';
import {
  deviceTrustApi,
  type DeviceTrustDelegationRequestItem,
  type RegisteredDeviceItem,
  type ReplaceDevicePayload,
} from '../api/device-trust.api';
import type { AdminDeviceBindingRequestResponse } from '@gps-attendance/shared';
import { ReasonModal } from '../components/ReasonModal';

type FilterStatus = 'ALL' | 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED' | 'HISTORY';
const PAGE_SIZE = 10;

export default function DevicesPage() {
  const { user, logout } = useAuth();

  const [devices, setDevices] = useState<RegisteredDeviceItem[]>([]);
  const [bindingRequests, setBindingRequests] = useState<
    AdminDeviceBindingRequestResponse[]
  >([]);
  const [page, setPage] = useState(1);
  const [totalDevices, setTotalDevices] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [bindingRequestPage, setBindingRequestPage] = useState(1);
  const [delegationPage, setDelegationPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingBindingRequests, setIsLoadingBindingRequests] =
    useState(false);
  const [sections, setSections] = useState<TeachingSectionOption[]>([]);
  const [delegationRequests, setDelegationRequests] = useState<
    DeviceTrustDelegationRequestItem[]
  >([]);
  const [isLoadingDelegationRequests, setIsLoadingDelegationRequests] =
    useState(false);
  const [reviewingDelegationRequestId, setReviewingDelegationRequestId] =
    useState<number | null>(null);
  const [updatingDelegationId, setUpdatingDelegationId] = useState<
    number | null
  >(null);
  const [reviewingRequestId, setReviewingRequestId] = useState<number | null>(
    null,
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('ALL');
  const [classFilter, setClassFilter] = useState('');
  const [classes, setClasses] = useState<string[]>([]);
  const [groupByClass, setGroupByClass] = useState(false);
  const [isDelegationExpanded, setIsDelegationExpanded] = useState(false);
  const [delegationSearch, setDelegationSearch] = useState('');
  const [isBindingBannerExpanded, setIsBindingBannerExpanded] = useState(false);
  const [globalStats, setGlobalStats] = useState({
    activeTotal: 0,
    trusted: 0,
    unverified: 0,
    blocked: 0,
    historyTotal: 0,
  });
  const [reasonAction, setReasonAction] = useState<{
    title: string;
    description: string;
    submitLabel: string;
    minimumLength: number;
    onSubmit: (note: string) => Promise<boolean>;
  } | null>(null);

  // Action states
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  // Modal đổi máy / thay thế thiết bị
  const [selectedDevice, setSelectedDevice] =
    useState<RegisteredDeviceItem | null>(null);
  const [modalMode, setModalMode] = useState<'reset' | 'replace'>('reset');
  const [newModel, setNewModel] = useState('');
  const [newPlatform, setNewPlatform] = useState('android');
  const [newDeviceId, setNewDeviceId] = useState('');
  const [note, setNote] = useState('');
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);

  const loadDevices = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await deviceTrustApi.list({
        search: search.trim() || undefined,
        trustStatus:
          statusFilter === 'ALL' || statusFilter === 'HISTORY'
            ? undefined
            : statusFilter,
        page,
        limit: PAGE_SIZE,
        className: classFilter || undefined,
        scope: statusFilter === 'HISTORY' ? 'history' : 'active',
      });
      setDevices(res.items);
      setTotalDevices(res.total);
      const nextTotalPages = Math.max(1, res.totalPages);
      setTotalPages(nextTotalPages);
      setPage((currentPage) => Math.min(currentPage, nextTotalPages));
      setGlobalStats(res.stats);
      setClasses(res.classes);
    } catch (err) {
      console.error('Lỗi khi tải danh sách thiết bị:', err);
      toast.error('Không thể tải danh sách thiết bị.');
    } finally {
      setIsLoading(false);
    }
  }, [page, search, statusFilter, classFilter]);

  const loadBindingRequests = useCallback(async () => {
    try {
      setIsLoadingBindingRequests(true);
      setBindingRequests(await deviceTrustApi.listBindingRequests());
    } catch (err) {
      console.error('Lỗi khi tải yêu cầu gắn thiết bị:', err);
      toast.error('Không thể tải hàng chờ yêu cầu gắn thiết bị.');
    } finally {
      setIsLoadingBindingRequests(false);
    }
  }, []);

  const loadDelegationRequests = useCallback(async () => {
    try {
      setIsLoadingDelegationRequests(true);
      setDelegationRequests(await deviceTrustApi.listDelegationRequests());
    } catch (err) {
      console.error('Lỗi khi tải yêu cầu ủy quyền thiết bị:', err);
      toast.error('Không thể tải hàng chờ yêu cầu ủy quyền thiết bị.');
    } finally {
      setIsLoadingDelegationRequests(false);
    }
  }, []);

  const loadClasses = useCallback(async () => {
    try {
      setClasses(await deviceTrustApi.listClasses());
    } catch (err) {
      console.error('Lỗi khi tải danh sách lớp sinh hoạt:', err);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    void loadBindingRequests();
  }, [loadBindingRequests]);

  useEffect(() => {
    void loadDelegationRequests();
  }, [loadDelegationRequests]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    void attendanceSessionsApi
      .getTeachingSections()
      .then(setSections)
      .catch((err: unknown) => {
        console.error('Lỗi khi tải danh sách lớp học phần:', err);
        toast.error('Không tải được cấu hình ủy quyền thiết bị theo lớp.');
      });
  }, []);

  const toggleSectionDelegation = async (section: TeachingSectionOption) => {
    if (updatingDelegationId !== null) return;
    const nextValue = !section.allowOrganizerDeviceTrust;
    setUpdatingDelegationId(section.id);
    try {
      const updated = await courseSectionsApi.setDeviceTrustDelegation(
        section.id,
        nextValue,
      );
      setSections((current) =>
        current.map((item) =>
          item.id === updated.id
            ? {
                ...item,
                allowOrganizerDeviceTrust: updated.allowOrganizerDeviceTrust,
              }
            : item,
        ),
      );
      toast.success(
        nextValue
          ? `Đã ủy quyền quản lý thiết bị cho lớp ${section.code}.`
          : `Đã tắt ủy quyền quản lý thiết bị cho lớp ${section.code}.`,
      );
    } catch (err) {
      console.error('Lỗi cập nhật ủy quyền thiết bị:', err);
      toast.error('Không cập nhật được quyền quản lý thiết bị của lớp.');
    } finally {
      setUpdatingDelegationId(null);
    }
  };

  const handleReviewDelegationRequest = (
    request: DeviceTrustDelegationRequestItem,
    action: 'approve' | 'reject',
  ) => {
    setReasonAction({
      title:
        action === 'approve'
          ? 'Duyệt yêu cầu bật ủy quyền'
          : 'Từ chối yêu cầu bật ủy quyền',
      description: `${action === 'approve' ? 'Bật quyền quản lý thiết bị' : 'Từ chối yêu cầu'} cho lớp ${request.section.code} (${request.section.course.code}). ${action === 'reject' ? 'Nhập lý do phản hồi cho giảng viên.' : 'Có thể thêm ghi chú kiểm toán.'}`,
      submitLabel: action === 'approve' ? 'Duyệt và bật quyền' : 'Từ chối yêu cầu',
      minimumLength: action === 'reject' ? 5 : 0,
      onSubmit: async (reviewNote) => {
        try {
          setReviewingDelegationRequestId(request.id);
          await deviceTrustApi.reviewDelegationRequest(
            request.id,
            action,
            reviewNote.trim() || undefined,
          );
          await Promise.all([
            loadDelegationRequests(),
            attendanceSessionsApi.getTeachingSections().then(setSections),
          ]);
          toast.success(
            action === 'approve'
              ? `Đã bật ủy quyền thiết bị cho lớp ${request.section.code}.`
              : `Đã từ chối yêu cầu của lớp ${request.section.code}.`,
          );
          return true;
        } catch (err) {
          console.error('Lỗi xử lý yêu cầu ủy quyền thiết bị:', err);
          toast.error('Không thể xử lý yêu cầu ủy quyền thiết bị.');
          return false;
        } finally {
          setReviewingDelegationRequestId(null);
        }
      },
    });
  };

  const handleReviewBindingRequest = async (
    request: AdminDeviceBindingRequestResponse,
    action: 'approve' | 'reject',
  ) => {
    if (action === 'approve') {
      if (
        !window.confirm(
          `Duyệt yêu cầu của ${request.userFullname}? Thiết bị sẽ được gắn và đánh dấu TRUSTED lâu dài. Các kiểm tra GPS và attestation vẫn được áp dụng.`,
        )
      ) {
        return;
      }
    } else {
      setReasonAction({
        title: 'Từ chối yêu cầu gắn thiết bị',
        description: `Nhập lý do từ chối yêu cầu của ${request.userFullname}.`,
        submitLabel: 'Từ chối yêu cầu',
        minimumLength: 5,
        onSubmit: async (reason) => {
          try {
            setReviewingRequestId(request.id);
            await deviceTrustApi.rejectBindingRequest(request.id, reason);
            toast.success(`Đã từ chối yêu cầu của ${request.userFullname}.`);
            await Promise.all([loadBindingRequests(), loadDevices()]);
            return true;
          } catch (err) {
            console.error('Lỗi khi từ chối yêu cầu gắn thiết bị:', err);
            toast.error('Không thể xử lý yêu cầu gắn thiết bị.');
            return false;
          } finally {
            setReviewingRequestId(null);
          }
        },
      });
      return;
    }

    try {
      setReviewingRequestId(request.id);
      await deviceTrustApi.approveBindingRequest(request.id);
      toast.success(
        `Đã duyệt yêu cầu của ${request.userFullname}; thiết bị đã TRUSTED.`,
      );
      await Promise.all([loadBindingRequests(), loadDevices()]);
    } catch (err) {
      console.error('Lỗi khi duyệt yêu cầu gắn thiết bị:', err);
      toast.error(
        'Không thể xử lý yêu cầu. Có thể thiết bị vẫn đang gắn với tài khoản khác.',
      );
    } finally {
      setReviewingRequestId(null);
    }
  };

  const handleTrustChange = async (
    deviceId: number,
    newStatus: 'BLOCKED' | 'UNVERIFIED',
  ) => {
    if (newStatus === 'UNVERIFIED') {
      setReasonAction({
        title: 'Gỡ chặn thiết bị',
        description:
          'Nhập ghi chú khi gỡ chặn. Thiết bị sẽ chuyển về UNVERIFIED.',
        submitLabel: 'Gỡ chặn',
        minimumLength: 0,
        onSubmit: async (reason) => {
          try {
            setUpdatingId(deviceId);
            await deviceTrustApi.updateTrust(
              deviceId,
              'UNVERIFIED',
              reason.trim() || undefined,
            );
            toast.success(
              'Đã gỡ chặn thiết bị. Thiết bị chuyển sang trạng thái Chờ xác minh.',
            );
            await loadDevices();
            return true;
          } catch (err) {
            console.error('Lỗi cập nhật device trust:', err);
            toast.error('Không thể cập nhật trạng thái thiết bị.');
            return false;
          } finally {
            setUpdatingId(null);
          }
        },
      });
      return;
    }

    setReasonAction({
      title: 'Chặn thiết bị',
      description: 'Nhập lý do chặn thiết bị trước khi xác nhận.',
      submitLabel: 'Chặn thiết bị',
      minimumLength: 5,
      onSubmit: async (reason) => {
        try {
          setUpdatingId(deviceId);
          await deviceTrustApi.updateTrust(deviceId, 'BLOCKED', reason);
          toast.success('Đã chặn thiết bị thành công!');
          await loadDevices();
          return true;
        } catch (err) {
          console.error('Lỗi cập nhật device trust:', err);
          toast.error('Không thể cập nhật trạng thái thiết bị.');
          return false;
        } finally {
          setUpdatingId(null);
        }
      },
    });
  };

  const handleApproveDevice = async (device: RegisteredDeviceItem) => {
    if (
      !window.confirm(
        `Duyệt thiết bị của ${device.userFullname}? Thiết bị sẽ được đánh dấu TRUSTED lâu dài. GPS và attestation vẫn được kiểm tra khi điểm danh.`,
      )
    ) {
      return;
    }

    try {
      setUpdatingId(device.id);
      await deviceTrustApi.approvePermanently(device.id);
      toast.success(
        `Đã duyệt thiết bị của ${device.userFullname}; thiết bị đã TRUSTED lâu dài.`,
      );
      await loadDevices();
    } catch (err) {
      console.error('Lỗi khi duyệt thiết bị:', err);
      toast.error(
        'Không thể duyệt thiết bị. Hãy tải lại danh sách và thử lại.',
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenChangeDeviceModal = (device: RegisteredDeviceItem) => {
    setSelectedDevice(device);
    setModalMode('reset');
    setNewModel('');
    setNewPlatform(device.platform || 'android');
    setNewDeviceId('');
    setNote(
      `Sinh viên ${device.userFullname} (${device.userCode}) đổi điện thoại`,
    );
  };

  const handleCloseModal = () => {
    setSelectedDevice(null);
    setIsSubmittingModal(false);
  };

  const handleSubmitChangeDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDevice) return;

    try {
      setIsSubmittingModal(true);
      if (modalMode === 'reset') {
        // Đặt lại thiết bị để sinh viên liên kết máy mới
        await deviceTrustApi.resetDevice(
          selectedDevice.id,
          note.trim() || undefined,
        );
        toast.success(
          `Đã đặt lại thiết bị cho sinh viên ${selectedDevice.userFullname}. Sinh viên có thể dùng điện thoại mới điểm danh.`,
        );
      } else {
        // Cập nhật thông tin máy mới trực tiếp
        const payload: ReplaceDevicePayload = {
          newModel: newModel.trim() || undefined,
          newPlatform: newPlatform.trim() || undefined,
          newDeviceId: newDeviceId.trim() || undefined,
          note: note.trim() || undefined,
        };
        await deviceTrustApi.replaceDevice(selectedDevice.id, payload);
        toast.success(
          `Đã thay thiết bị cho sinh viên ${selectedDevice.userFullname}. Thiết bị mới đang chờ xác minh; hãy duyệt Trust riêng sau khi kiểm tra.`,
        );
      }
      handleCloseModal();
      void loadDevices();
    } catch (err) {
      console.error('Lỗi khi đổi thiết bị:', err);
      toast.error('Không thể thực hiện thao tác đổi thiết bị.');
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const copyToClipboard = (text: string) => {
    void navigator.clipboard.writeText(text);
    toast.info('Đã sao chép mã thiết bị!');
  };

  const delegationQuery = delegationSearch.trim().toLowerCase();
  const filteredSections = sections.filter((section) => {
    if (!delegationQuery) return true;
    return [
      section.code,
      section.course.code,
      section.course.name,
      section.lecturerName,
      section.lecturerCode,
      ...(section.lecturers?.map(
        (lecturer) => `${lecturer.fullname} ${lecturer.code}`,
      ) ?? []),
    ].some((value) => value?.toLowerCase().includes(delegationQuery));
  });
  const delegationPageCount = Math.max(
    1,
    Math.ceil(filteredSections.length / PAGE_SIZE),
  );
  const currentDelegationPage = Math.min(delegationPage, delegationPageCount);
  const visibleSections = filteredSections.slice(
    (currentDelegationPage - 1) * PAGE_SIZE,
    currentDelegationPage * PAGE_SIZE,
  );
  const bindingRequestPageCount = Math.max(
    1,
    Math.ceil(bindingRequests.length / PAGE_SIZE),
  );
  const currentBindingRequestPage = Math.min(
    bindingRequestPage,
    bindingRequestPageCount,
  );
  const visibleBindingRequests = bindingRequests.slice(
    (currentBindingRequestPage - 1) * PAGE_SIZE,
    currentBindingRequestPage * PAGE_SIZE,
  );

  return (
    <div className="flex h-screen bg-[#f6faf7] text-slate-900 font-sans">
      <DashboardSidebar user={user} onLogout={logout} />

      <main className="flex-1 overflow-y-auto bg-[#f6faf7] p-6 lg:p-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-gray-800">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-3">
              📱 Quản lý thiết bị & Đăng ký chính chủ
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Kiểm soát thiết bị sinh viên theo cơ chế{' '}
              <strong>Device Trust</strong>. Duyệt tin cậy máy đầu kỳ và hỗ trợ
              cập nhật khi sinh viên đổi điện thoại.
            </p>
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 my-6">
          <div className="bg-white border border-gray-800 rounded-xl p-4">
            <span className="text-xs font-medium text-slate-600 uppercase tracking-wider">
              Tổng thiết bị ghi nhận
            </span>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {globalStats.activeTotal}
              <p className="mt-1 text-xs font-normal text-slate-500">
                Lịch sử đã gỡ: {globalStats.historyTotal}
              </p>
            </div>
          </div>
          <div className="bg-white border border-gray-800 rounded-xl p-4">
            <span className="text-xs font-medium text-emerald-700 uppercase tracking-wider">
              Thiết bị TRUSTED / ngoại lệ
            </span>
            <div className="mt-2 text-2xl font-bold text-emerald-700">
              {globalStats.trusted}
            </div>
          </div>
          <div className="bg-white border border-gray-800 rounded-xl p-4">
            <span className="text-xs font-medium text-amber-700 uppercase tracking-wider">
              Chờ phê duyệt (UNVERIFIED)
            </span>
            <div className="mt-2 text-2xl font-bold text-amber-700">
              {globalStats.unverified}
            </div>
          </div>
          <div className="bg-white border border-gray-800 rounded-xl p-4">
            <span className="text-xs font-medium text-rose-700 uppercase tracking-wider">
              Bị chặn (BLOCKED)
            </span>
            <div className="mt-2 text-2xl font-bold text-rose-700">
              {globalStats.blocked}
            </div>
          </div>
        </div>

        <section className="bg-white border border-gray-800 rounded-xl p-4 mb-6">
          <button
            type="button"
            onClick={() => setIsDelegationExpanded((value) => !value)}
            className="flex w-full items-center justify-between text-left"
          >
            <span>
              <span className="text-sm font-bold text-slate-900">
                Ủy quyền quản lý thiết bị theo lớp
              </span>
              <span className="ml-2 text-xs font-medium text-slate-500">
                (
                {
                  sections.filter(
                    (section) => section.allowOrganizerDeviceTrust,
                  ).length
                }
                /{sections.length} lớp đang bật)
              </span>
            </span>
            <span className="text-slate-500">
              {isDelegationExpanded ? '▴' : '▾'}
            </span>
          </button>
          {isDelegationExpanded && (
            <div className="mt-3">
              <p className="mb-2 text-xs text-slate-600">
                Khi bật, giảng viên phụ trách lớp có thể duyệt, khóa, thay thế
                và reset thiết bị của sinh viên đã ghi danh trong lớp đó.
              </p>
              <input
                value={delegationSearch}
                onChange={(event) => {
                  setDelegationSearch(event.target.value);
                  setDelegationPage(1);
                }}
                placeholder="Tìm mã lớp, tên môn hoặc tên giảng viên..."
                className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              {sections.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">
                  Chưa có lớp học phần để cấu hình.
                </p>
              ) : (
                <>
                  <div className="max-h-72 space-y-2 overflow-y-auto overscroll-contain pr-2">
                    {visibleSections.length === 0 ? (
                      <p className="py-3 text-xs text-slate-500">
                        Không tìm thấy lớp phù hợp.
                      </p>
                    ) : (
                      visibleSections.map((section) => (
                        <div
                          key={section.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                        >
                          <div className="text-xs">
                            <p className="font-semibold text-slate-900">
                              {section.course.code} · {section.code}
                            </p>
                            <p className="text-slate-500">
                              {section.course.name} · {section.term.name}
                            </p>
                            <p className="mt-1 text-slate-700">
                              Giảng viên:{' '}
                              {[
                                section.lecturerName && section.lecturerCode
                                  ? `${section.lecturerName} (${section.lecturerCode})`
                                  : section.lecturerName,
                                ...(section.lecturers?.map(
                                  (lecturer) =>
                                    `${lecturer.fullname} (${lecturer.code})`,
                                ) ?? []),
                              ]
                                .filter(
                                  (value, index, values) =>
                                    Boolean(value) &&
                                    values.indexOf(value) === index,
                                )
                                .join(', ') || 'Chưa phân công'}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={section.allowOrganizerDeviceTrust}
                            disabled={updatingDelegationId !== null}
                            onClick={() =>
                              void toggleSectionDelegation(section)
                            }
                            className={`rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                              section.allowOrganizerDeviceTrust
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {updatingDelegationId === section.id
                              ? 'Đang lưu…'
                              : section.allowOrganizerDeviceTrust
                                ? 'Đang bật'
                                : 'Đang tắt'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  {filteredSections.length > PAGE_SIZE && (
                    <Pagination
                      currentPage={currentDelegationPage}
                      totalPages={delegationPageCount}
                      totalItems={filteredSections.length}
                      pageSize={PAGE_SIZE}
                      onPageChange={setDelegationPage}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </section>

        <section className="bg-white border border-gray-800 rounded-xl p-4 mb-6">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-slate-900">
              Yêu cầu bật ủy quyền thiết bị ({delegationRequests.length})
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Khi duyệt, giảng viên được phân công có thể quản lý thiết bị trong
              lớp; thao tác vẫn được ghi audit.
            </p>
          </div>
          {isLoadingDelegationRequests ? (
            <p className="py-4 text-center text-xs text-slate-500">
              Đang tải yêu cầu…
            </p>
          ) : delegationRequests.length === 0 ? (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Không có yêu cầu đang chờ xử lý.
            </p>
          ) : (
            <div className="max-h-96 space-y-3 overflow-y-auto overscroll-contain pr-2">
              {delegationRequests.map((request) => (
                <article
                  key={request.id}
                  className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-[#f8fbf9] p-3 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0 text-xs">
                    <p className="font-semibold text-slate-900">
                      {request.section.course.code} · {request.section.code} ·{' '}
                      {request.section.course.name}
                    </p>
                    <p className="mt-1 text-slate-600">
                      {request.section.term.name} · yêu cầu bởi{' '}
                      {request.requester.fullname} ({request.requester.code})
                    </p>
                    {request.requestNote && (
                      <p className="mt-1 text-slate-700">
                        Lý do: {request.requestNote}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500">
                      Gửi lúc {new Date(request.createdAt).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      disabled={reviewingDelegationRequestId === request.id}
                      onClick={() =>
                        handleReviewDelegationRequest(request, 'approve')
                      }
                      className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      Duyệt và bật quyền
                    </button>
                    <button
                      type="button"
                      disabled={reviewingDelegationRequestId === request.id}
                      onClick={() =>
                        handleReviewDelegationRequest(request, 'reject')
                      }
                      className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      Từ chối
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-gray-800 rounded-xl p-4 mb-6">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Yêu cầu gắn thiết bị từ Mobile
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Duyệt sẽ gắn thiết bị và cấp TRUSTED lâu dài. GPS, attestation
                và các kiểm tra bảo mật khác vẫn được yêu cầu khi điểm danh.
              </p>
            </div>
          </div>
          {bindingRequests.length === 0 && !isLoadingBindingRequests ? (
            <button
              type="button"
              onClick={() => setIsBindingBannerExpanded((value) => !value)}
              className="flex w-full items-center gap-2 py-2 text-left text-xs text-slate-600"
            >
              <span aria-hidden="true">ⓘ</span>
              Yêu cầu gắn thiết bị từ Mobile: không có yêu cầu đang chờ duyệt.
              <span className="ml-auto">
                {isBindingBannerExpanded ? '▴' : '▾'}
              </span>
            </button>
          ) : isLoadingBindingRequests ? (
            <p className="py-4 text-center text-xs text-slate-500">
              Đang tải yêu cầu...
            </p>
          ) : (
            <>
              <div className="max-h-[640px] space-y-3 overflow-y-auto overscroll-contain pr-2">
                {visibleBindingRequests.map((request) => (
                  <article
                    key={request.id}
                    className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-[#f8fbf9] p-3 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 space-y-1 text-xs">
                      <div className="font-semibold text-slate-900">
                        {request.userFullname} ({request.userCode})
                        {request.userEmail ? ` · ${request.userEmail}` : ''}
                      </div>
                      <div className="text-slate-700">
                        {request.model || 'Thiết bị chưa rõ model'} ·{' '}
                        {request.platform.toUpperCase()}
                      </div>
                      <div className="break-all font-mono text-slate-600">
                        {request.deviceId}
                      </div>
                      <div className="text-slate-700">
                        Lý do: {request.reason}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Gửi lúc{' '}
                        {new Date(request.requestedAt).toLocaleString('vi-VN')}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        disabled={reviewingRequestId === request.id}
                        onClick={() =>
                          void handleReviewBindingRequest(request, 'approve')
                        }
                        className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        Duyệt
                      </button>
                      <button
                        type="button"
                        disabled={reviewingRequestId === request.id}
                        onClick={() =>
                          void handleReviewBindingRequest(request, 'reject')
                        }
                        className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        Từ chối
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {bindingRequests.length > PAGE_SIZE && (
                <div className="mt-3 border-t border-slate-200 pt-2">
                  <Pagination
                    currentPage={currentBindingRequestPage}
                    totalPages={bindingRequestPageCount}
                    totalItems={bindingRequests.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setBindingRequestPage}
                  />
                </div>
              )}
            </>
          )}
        </section>

        {/* Filter and Search Bar */}
        <div className="bg-white border border-gray-800 rounded-xl p-4 mb-6 flex flex-col md:flex-row gap-4 items-center">
          <div className="flex w-full min-w-0 flex-1 items-center gap-2">
            <div className="relative min-w-[240px] flex-1 md:max-w-96">
              <input
                type="text"
                placeholder="🔍 Tìm MSSV, tên SV, lớp (CTK47B), model, Device ID..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg bg-[#f6faf7] border border-gray-700 px-3.5 py-2 text-sm text-slate-900 placeholder-gray-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={classFilter}
              onChange={(event) => {
                setClassFilter(event.target.value);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-gray-700 bg-[#f6faf7] px-3 text-xs text-slate-700"
            >
              <option value="">Lớp: Tất cả lớp</option>
              {classes.map((className) => (
                <option key={className} value={className}>
                  {className}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-pressed={groupByClass}
              onClick={() => setGroupByClass((value) => !value)}
              className={`h-10 rounded-lg border px-3 text-xs font-semibold ${
                groupByClass
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-gray-700 text-slate-600'
              }`}
            >
              {groupByClass ? '▦ Bỏ gom theo lớp' : '▦ Gom theo lớp'}
            </button>
          </div>

          {/* Filter Status Tabs */}
          <div className="flex flex-wrap gap-1.5 w-full md:w-auto">
            {(
              [
                { key: 'ALL', label: `Tất cả (${globalStats.activeTotal})` },
                {
                  key: 'UNVERIFIED',
                  label: `Chờ duyệt (${globalStats.unverified})`,
                },
                {
                  key: 'TRUSTED',
                  label: `Đã tin cậy (${globalStats.trusted})`,
                },
                { key: 'BLOCKED', label: `Bị chặn (${globalStats.blocked})` },
                {
                  key: 'HISTORY',
                  label: `Lịch sử (${globalStats.historyTotal})`,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setStatusFilter(item.key);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === item.key
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-[#f6faf7] text-slate-600 hover:text-slate-800 border border-gray-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Device Table */}
        {groupByClass && (
          <div className="mb-4 grid max-h-[320px] gap-3 overflow-y-auto overscroll-contain md:grid-cols-3">
            {[
              ...new Set(
                devices.map((device) => device.className).filter(Boolean),
              ),
            ]
              .sort((left, right) => String(left).localeCompare(String(right)))
              .map((className) => {
                const classDevices = devices.filter(
                  (device) => device.className === className,
                );
                return (
                  <div
                    key={className}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <p className="font-semibold text-slate-900">{className}</p>
                    <p className="mt-1 text-slate-600">
                      Tin cậy:{' '}
                      {
                        classDevices.filter(
                          (device) => device.trustStatus === 'TRUSTED',
                        ).length
                      }
                      {' · '}Chờ duyệt:{' '}
                      {
                        classDevices.filter(
                          (device) => device.trustStatus === 'UNVERIFIED',
                        ).length
                      }
                    </p>
                  </div>
                );
              })}
          </div>
        )}
        <div className="bg-white border border-gray-800 rounded-xl overflow-hidden shadow-lg">
          <div className="max-h-[640px] overflow-auto overscroll-contain">
            <table className="w-full text-left border-collapse text-xs md:text-sm">
              <thead>
                <tr className="border-b border-gray-800 bg-[#edf4ef] text-gray-600 font-semibold uppercase text-[11px] tracking-wider">
                  <th className="py-3 px-4">Sinh viên &amp; Lớp</th>
                  <th className="py-3 px-4">Thiết bị & Nền tảng</th>
                  <th className="py-3 px-4">Mã thiết bị (Device ID)</th>
                  <th className="py-3 px-4 text-center">Trạng thái</th>
                  <th className="py-3 px-4">Lần cuối thấy</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-gray-500">
                      Đang tải danh sách thiết bị...
                    </td>
                  </tr>
                ) : devices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-gray-500">
                      Không tìm thấy thiết bị nào phù hợp.
                    </td>
                  </tr>
                ) : (
                  devices.map((device) => {
                    const isUnverified = device.trustStatus === 'UNVERIFIED';
                    const isTrusted = device.trustStatus === 'TRUSTED';
                    const isBlocked = device.trustStatus === 'BLOCKED';

                    return (
                      <tr
                        key={device.id}
                        className="hover:bg-[#edf4ef]/70 transition-colors"
                      >
                        {/* Sinh viên */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {device.userFullname}
                          </div>
                          <div className="text-xs text-green-800 font-mono mt-0.5">
                            MSSV: {device.userCode}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {device.userEmail}
                          </div>
                          {device.className && (
                            <span className="mt-1 inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                              {device.className}
                            </span>
                          )}
                        </td>

                        {/* Model & Platform */}
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-700">
                            {device.model || 'Thiết bị không rõ model'}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                device.platform?.toLowerCase() === 'ios'
                                  ? 'bg-green-50 text-green-800 border border-green-200'
                                  : 'bg-green-50 text-green-800 border border-green-200'
                              }`}
                            >
                              {device.platform?.toUpperCase() || 'UNKNOWN'}
                            </span>
                          </div>
                        </td>

                        {/* Device ID */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className="font-mono text-xs text-gray-600 bg-[#f6faf7] px-2 py-1 rounded border border-gray-800 truncate max-w-[150px] inline-block"
                              title={device.deviceId}
                            >
                              {device.deviceId}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(device.deviceId)}
                              title="Sao chép Device ID"
                              className="text-slate-600 hover:text-slate-800 text-xs"
                            >
                              📋
                            </button>
                          </div>
                          {device.wasUsedByAnotherAccount && (
                            <span className="mt-1 inline-flex rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              ⚠ Từng gắn ở TK khác
                            </span>
                          )}
                        </td>

                        {/* Status Badge */}
                        <td className="py-3 px-4 text-center">
                          {!device.isActive ? (
                            <span
                              className={`mb-1 inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                                device.historyStatus === 'RESET'
                                  ? 'bg-slate-100 text-slate-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {device.historyStatus === 'RESET'
                                ? 'Đã gỡ / Reset'
                                : device.historyStatus === 'BLOCKED'
                                  ? 'Đã chặn'
                                  : 'Lịch sử thiết bị'}
                            </span>
                          ) : (
                            <>
                              {device.trustedExceptionSessionId !== null && (
                                <div className="flex flex-col items-center gap-1">
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                                    {device.trustedExceptionUsedAt
                                      ? 'Ngoại lệ đã sử dụng'
                                      : device.trustedExceptionExpiresAt &&
                                          new Date(
                                            device.trustedExceptionExpiresAt,
                                          ) <= new Date()
                                        ? 'Ngoại lệ đã hết hạn'
                                        : 'Ngoại lệ phiên (TRUSTED)'}
                                  </span>
                                  {device.trustedExceptionExpiresAt && (
                                    <span className="text-[10px] text-slate-500">
                                      Hết hạn{' '}
                                      {new Date(
                                        device.trustedExceptionExpiresAt,
                                      ).toLocaleString('vi-VN')}
                                    </span>
                                  )}
                                  {device.trustedExceptionUsedAt && (
                                    <span className="text-[10px] text-amber-700">
                                      Đã sử dụng
                                    </span>
                                  )}
                                </div>
                              )}
                              {isUnverified && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-semibold text-amber-800">
                                  ⏳ Chờ duyệt (UNVERIFIED)
                                </span>
                              )}
                              {isTrusted &&
                                device.trustedExceptionSessionId === null && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                                    ✓ Tin cậy lâu dài
                                  </span>
                                )}
                              {isBlocked && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-800">
                                  ✕ Đã chặn (BLOCKED)
                                </span>
                              )}
                            </>
                          )}
                        </td>

                        {/* Last seen */}
                        <td className="py-3 px-4 text-xs text-gray-400">
                          <div>
                            {new Date(device.lastSeenAt).toLocaleString(
                              'vi-VN',
                            )}
                          </div>
                          <div className="text-[10px] text-gray-600 mt-0.5">
                            Đăng ký:{' '}
                            {new Date(device.firstSeenAt).toLocaleDateString(
                              'vi-VN',
                            )}
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            {!device.isActive ? (
                              <button
                                type="button"
                                onClick={() =>
                                  toast.info(
                                    `AuditLog: thiết bị ${device.deviceId} · sinh viên ${device.userCode}`,
                                  )
                                }
                                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                              >
                                Xem Audit Log
                              </button>
                            ) : (
                              <>
                                {isUnverified && (
                                  <button
                                    type="button"
                                    disabled={updatingId === device.id}
                                    onClick={() =>
                                      void handleApproveDevice(device)
                                    }
                                    className="rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800 transition-colors disabled:opacity-50"
                                  >
                                    Duyệt tin cậy
                                  </button>
                                )}
                                {isBlocked && (
                                  <button
                                    type="button"
                                    disabled={updatingId === device.id}
                                    onClick={() =>
                                      void handleTrustChange(
                                        device.id,
                                        'UNVERIFIED',
                                      )
                                    }
                                    className="rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 text-xs font-semibold text-amber-800 transition-colors disabled:opacity-50"
                                  >
                                    Gỡ chặn
                                  </button>
                                )}
                                {/* Nút Block */}
                                {!isBlocked && (
                                  <button
                                    type="button"
                                    disabled={updatingId === device.id}
                                    onClick={() =>
                                      void handleTrustChange(
                                        device.id,
                                        'BLOCKED',
                                      )
                                    }
                                    className="rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-800 transition-colors disabled:opacity-50"
                                  >
                                    Chặn
                                  </button>
                                )}

                                {/* Nút Đổi điện thoại */}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenChangeDeviceModal(device)
                                  }
                                  className="rounded bg-green-50 hover:bg-green-100 border border-green-200 px-2.5 py-1 text-xs font-semibold text-green-800 transition-colors"
                                >
                                  🔄 Đổi máy
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
                </tbody>
              </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="p-4 border-t border-gray-800 bg-[#edf4ef]">
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                totalItems={totalDevices}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
            </div>
          )}
        </div>
      </main>

      {/* Modal Đổi điện thoại cho sinh viên */}
      {selectedDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-gray-700 p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-gray-700">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                🔄 Cập nhật / Đổi điện thoại cho sinh viên
              </h3>
              <button
                type="button"
                onClick={handleCloseModal}
                className="text-slate-600 hover:text-slate-900 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {/* Thông tin sinh viên */}
            <div className="my-4 rounded-xl bg-[#f6faf7] border border-gray-800 p-3.5 text-xs text-gray-700 space-y-1">
              <div>
                <span className="text-gray-500">Sinh viên:</span>{' '}
                <strong className="text-slate-900">
                  {selectedDevice.userFullname}
                </strong>{' '}
                (MSSV: {selectedDevice.userCode})
              </div>
              <div>
                <span className="text-slate-600">Thiết bị hiện tại:</span>{' '}
                <span className="text-amber-800 font-medium">
                  {selectedDevice.model || 'Không rõ'} (
                  {selectedDevice.platform})
                </span>
              </div>
              <div className="truncate">
                <span className="text-slate-600">Device ID:</span>{' '}
                <code className="text-slate-700">
                  {selectedDevice.deviceId}
                </code>
              </div>
            </div>

            {/* Chọn chế độ đổi máy */}
            <div className="grid grid-cols-2 gap-2 mb-4">
              <button
                type="button"
                onClick={() => setModalMode('reset')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold text-center border transition-all ${
                  modalMode === 'reset'
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                    : 'bg-[#f6faf7] border-gray-700 text-slate-600 hover:text-slate-800'
                }`}
              >
                Cách 1: Cho phép tự liên kết máy mới (Reset)
              </button>
              <button
                type="button"
                onClick={() => setModalMode('replace')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold text-center border transition-all ${
                  modalMode === 'replace'
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                    : 'bg-[#f6faf7] border-gray-700 text-slate-600 hover:text-slate-800'
                }`}
              >
                Cách 2: Nhập thông tin máy mới thủ công
              </button>
            </div>

            <form onSubmit={handleSubmitChangeDevice}>
              {modalMode === 'reset' ? (
                <div className="rounded-xl bg-green-50 border border-green-200 p-4 mb-4 text-xs text-slate-700 space-y-2">
                  <p className="font-semibold text-green-800">
                    💡 Hướng dẫn quy trình:
                  </p>
                  <p>
                    Hệ thống sẽ <strong>gỡ bỏ đăng ký của điện thoại cũ</strong>
                    . Khi sinh viên đăng nhập và điểm danh bằng điện thoại mới,
                    hệ thống sẽ tự động ghi nhận máy mới để giảng viên phê duyệt
                    tin cậy.
                  </p>
                  <div className="mt-2">
                    <label className="block text-slate-700 font-medium mb-1">
                      Ghi chú xác nhận đổi máy:
                    </label>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="VD: Sinh viên đổi điện thoại mới do máy cũ bị mất/hỏng..."
                      className="w-full rounded-lg bg-[#f6faf7] border border-gray-700 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 mb-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tên Model máy mới (VD: iPhone 15, Samsung Galaxy S24):
                    </label>
                    <input
                      type="text"
                      value={newModel}
                      onChange={(e) => setNewModel(e.target.value)}
                      placeholder="Nhập tên điện thoại mới..."
                      required
                      className="w-full rounded-lg bg-[#f6faf7] border border-gray-700 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Hệ điều hành:
                    </label>
                    <select
                      value={newPlatform}
                      onChange={(e) => setNewPlatform(e.target.value)}
                      className="w-full rounded-lg bg-[#f6faf7] border border-gray-700 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                    >
                      <option value="android">Android</option>
                      <option value="ios">iOS (iPhone/iPad)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mã định danh thiết bị mới (Device ID - tùy chọn):
                    </label>
                    <input
                      type="text"
                      value={newDeviceId}
                      onChange={(e) => setNewDeviceId(e.target.value)}
                      placeholder="Để trống nếu sinh viên chưa biết mã thiết bị..."
                      className="w-full rounded-lg bg-[#f6faf7] border border-gray-700 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Ghi chú xác nhận:
                    </label>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Ghi chú xác thực..."
                      className="w-full rounded-lg bg-[#f6faf7] border border-gray-700 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-gray-700">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isSubmittingModal}
                  className="rounded-lg bg-gray-800 hover:bg-gray-700 px-4 py-2 text-xs font-semibold text-gray-300"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="rounded-lg bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-md disabled:opacity-50"
                >
                  {isSubmittingModal
                    ? 'Đang xử lý...'
                    : modalMode === 'reset'
                      ? 'Xác nhận gỡ thiết bị cũ'
                      : 'Lưu & Duyệt tin cậy máy mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ReasonModal
        isOpen={reasonAction !== null}
        title={reasonAction?.title ?? ''}
        description={reasonAction?.description ?? ''}
        minimumLength={reasonAction?.minimumLength ?? 5}
        submitLabel={reasonAction?.submitLabel ?? 'Xác nhận'}
        onClose={() => setReasonAction(null)}
        onSubmit={(note) =>
          reasonAction ? reasonAction.onSubmit(note) : Promise.resolve(false)
        }
      />
    </div>
  );
}
