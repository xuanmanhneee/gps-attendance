import { useCallback, useEffect, useMemo, useState } from 'react';
import { MdChevronLeft, MdChevronRight, MdSearch } from 'react-icons/md';
import { toast } from 'react-toastify';
import { deviceTrustApi } from '../api/device-trust.api';
import type {
  SectionDeviceStudent,
  SectionDevicesResponse,
} from '../api/device-trust.api';
import { ReasonModal } from './ReasonModal';

const SECTION_DEVICE_PAGE_SIZE = 10;
const MAX_BATCH_REQUESTS = 100;

const getPageNumbers = (
  pageCount: number,
  currentPage: number,
): Array<number | 'ellipsis'> => {
  if (pageCount <= 5) {
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }
  if (currentPage <= 3) return [1, 2, 3, 'ellipsis', pageCount];
  if (currentPage >= pageCount - 2) {
    return [1, 'ellipsis', pageCount - 2, pageCount - 1, pageCount];
  }
  return [
    1,
    'ellipsis',
    currentPage - 1,
    currentPage,
    currentPage + 1,
    'ellipsis',
    pageCount,
  ];
};

type PendingReasonAction = {
  title: string;
  description: string;
  submitLabel: string;
  onSubmit: (note: string) => Promise<boolean>;
};

export function SectionDevicesPanel({
  sectionId,
  sessionId,
  sessionOpen = false,
  actorRole,
}: {
  sectionId: number;
  sessionId?: number;
  sessionOpen?: boolean;
  actorRole: 'admin' | 'organizer';
}) {
  const [data, setData] = useState<SectionDevicesResponse | null>(null);
  const [delegationRequest, setDelegationRequest] = useState<{
    id: number;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    requestNote: string | null;
    reviewerNote: string | null;
    createdAt: string;
    reviewedAt: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [reasonAction, setReasonAction] =
    useState<PendingReasonAction | null>(null);
  const [selectedRequestIds, setSelectedRequestIds] = useState<number[]>([]);
  const organizerCanManage =
    actorRole === 'admin' || data?.section.allowOrganizerDeviceTrust === true;
  const requiredNoteLength = actorRole === 'organizer' ? 5 : 0;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [devices, latestRequest] = await Promise.all([
        deviceTrustApi.listSectionDevices(sectionId),
        deviceTrustApi.getSectionDelegationRequest(sectionId),
      ]);
      setData(devices);
      setDelegationRequest(latestRequest);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không tải được danh sách thiết bị.',
      );
    } finally {
      setLoading(false);
    }
  }, [sectionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredStudents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return (data?.students ?? []).filter((student) => {
      if (!query) return true;
      const request = student.latestBindingRequest;
      const searchableValues = [
        student.userCode,
        student.userFullname,
        student.userEmail ?? '',
        ...student.devices.flatMap((device) => [
          device.deviceId,
          device.model ?? '',
          device.platform,
          device.trustStatus,
        ]),
        request?.deviceId ?? '',
        request?.model ?? '',
        request?.platform ?? '',
        request?.reason ?? '',
        request?.status ?? '',
      ];
      return searchableValues
        .join(' ')
        .toLocaleLowerCase('vi')
        .includes(query);
    });
  }, [data, search]);

  const pageCount = Math.max(
    1,
    Math.ceil(filteredStudents.length / SECTION_DEVICE_PAGE_SIZE),
  );
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * SECTION_DEVICE_PAGE_SIZE;
  const pageStudents = filteredStudents.slice(
    pageStart,
    pageStart + SECTION_DEVICE_PAGE_SIZE,
  );
  const pageNumbers = getPageNumbers(pageCount, currentPage);
  const allPendingRequestIds = (data?.students ?? []).flatMap((student) =>
    student.latestBindingRequest?.status === 'PENDING'
      ? [student.latestBindingRequest.id]
      : [],
  );
  const pendingRequests = filteredStudents.flatMap((student) =>
    student.latestBindingRequest?.status === 'PENDING'
      ? [
          {
            id: student.latestBindingRequest.id,
          },
        ]
      : [],
  );
  const selectedPendingRequestIds = selectedRequestIds.filter((requestId) =>
    allPendingRequestIds.includes(requestId),
  );
  const selectablePendingRequestIds = pendingRequests
    .slice(0, MAX_BATCH_REQUESTS)
    .map(({ id }) => id);
  const allPendingSelected =
    selectablePendingRequestIds.length > 0 &&
    selectablePendingRequestIds.every((id) =>
      selectedPendingRequestIds.includes(id),
    );

  const runAction = async (
    key: string,
    action: () => Promise<unknown>,
    successMessage: string,
  ): Promise<boolean> => {
    setBusyKey(key);
    try {
      await action();
      toast.success(successMessage);
      await load();
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không thể cập nhật thiết bị.',
      );
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const openReasonAction = (
    action: PendingReasonAction,
  ) => setReasonAction(action);

  const handleBatchReview = async (
    action: 'approve' | 'reject',
    note: string,
  ): Promise<boolean> => {
    if (selectedPendingRequestIds.length === 0 || busyKey !== null) {
      return false;
    }
    setBusyKey(`batch-${action}`);
    try {
      const result = await deviceTrustApi.batchReviewSectionBindingRequests(
        sectionId,
        selectedPendingRequestIds,
        action,
        note,
      );
      setSelectedRequestIds([]);
      if (result.succeededCount > 0) {
        toast.success(
          `Đã ${action === 'approve' ? 'duyệt' : 'từ chối'} ${result.succeededCount} yêu cầu.`,
        );
      }
      if (result.failedCount > 0) {
        const failures = result.results.filter(({ success }) => !success);
        console.error('Một số yêu cầu thiết bị không xử lý được:', failures);
        toast.error(
          `${result.failedCount} yêu cầu chưa xử lý được: ${failures
            .slice(0, 3)
            .map(({ requestId, message }) => `#${requestId}: ${message ?? 'Lỗi không xác định'}`)
            .join(' · ')}`,
        );
      }
      await load();
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không thể xử lý hàng loạt yêu cầu thiết bị.',
      );
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const submitDelegationRequest = async (note: string): Promise<boolean> => {
    try {
      const request = await deviceTrustApi.submitSectionDelegationRequest(
        sectionId,
        note,
      );
      setDelegationRequest(request);
      toast.success('Đã gửi yêu cầu bật ủy quyền thiết bị tới Admin.');
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không thể gửi yêu cầu bật ủy quyền.',
      );
      return false;
    }
  };

  const renderStudent = (student: SectionDeviceStudent) => {
    const { used, limit } = student.organizerDeviceChanges;
    const hasChangeAllowance = actorRole === 'admin' || used < limit;
    const request = student.latestBindingRequest;
    const requestChangesDevice =
      request?.status === 'PENDING' &&
      student.devices.some((device) => device.deviceId !== request.deviceId);

    return (
      <article
        key={student.userId}
        className="rounded-lg border border-slate-200 p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-slate-900">
              {student.userFullname}
            </h3>
            <p className="text-xs text-slate-500">
              {student.userCode} · {student.userEmail ?? 'Không có email'}
            </p>
            {actorRole === 'organizer' && (
              <p className="mt-1 text-xs font-medium text-slate-600">
                Đã dùng {used}/{limit} lượt reset/đổi máy trong học kỳ
              </p>
            )}
          </div>
        </div>

        {request?.status === 'PENDING' && (
          <div className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-950">
            {organizerCanManage && (
              <label className="mb-2 flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={selectedPendingRequestIds.includes(request.id)}
                  disabled={
                    busyKey !== null ||
                    (!selectedPendingRequestIds.includes(request.id) &&
                      selectedPendingRequestIds.length >= MAX_BATCH_REQUESTS)
                  }
                  onChange={(event) =>
                    setSelectedRequestIds((current) =>
                      event.target.checked
                        ? [
                            ...new Set([...current, request.id]),
                          ].slice(0, MAX_BATCH_REQUESTS)
                        : current.filter((id) => id !== request.id),
                    )
                  }
                  className="h-4 w-4 accent-emerald-700"
                />
                Chọn yêu cầu này để xử lý hàng loạt
              </label>
            )}
            <p>
              Yêu cầu gắn {request.deviceId}
              {request.isDuplicateDeviceId && (
                <span className="ml-2 font-semibold text-rose-700">
                  ⚠ Device ID đang được gắn với tài khoản khác
                </span>
              )}
              {' · '}
              {request.reason}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={
                  !organizerCanManage ||
                  busyKey !== null ||
                  (actorRole === 'organizer' &&
                    requestChangesDevice &&
                    !hasChangeAllowance)
                }
                onClick={() =>
                  openReasonAction({
                    title: 'Duyệt yêu cầu gắn thiết bị',
                    description: `Nhập lý do duyệt thiết bị cho ${student.userCode}.`,
                    submitLabel: 'Duyệt yêu cầu',
                    onSubmit: (note) =>
                      runAction(
                        `approve-${request.id}`,
                        () =>
                          deviceTrustApi.approveSectionBindingRequest(
                            sectionId,
                            request.id,
                            note,
                          ),
                        'Đã duyệt yêu cầu gắn thiết bị.',
                      ),
                  })
                }
                className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Duyệt
              </button>
              <button
                type="button"
                disabled={!organizerCanManage || busyKey !== null}
                onClick={() =>
                  openReasonAction({
                    title: 'Từ chối yêu cầu gắn thiết bị',
                    description: `Nhập lý do từ chối yêu cầu của ${student.userCode}.`,
                    submitLabel: 'Từ chối yêu cầu',
                    onSubmit: (note) =>
                      runAction(
                        `reject-${request.id}`,
                        () =>
                          deviceTrustApi.rejectSectionBindingRequest(
                            sectionId,
                            request.id,
                            note,
                          ),
                        'Đã từ chối yêu cầu gắn thiết bị.',
                      ),
                  })
                }
                className="rounded border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-50"
              >
                Từ chối
              </button>
            </div>
            {actorRole === 'organizer' &&
              requestChangesDevice &&
              !hasChangeAllowance && (
                <p className="mt-2 text-xs font-medium text-rose-800">
                  Đã đạt hạn mức đổi thiết bị trong học kỳ; chuyển Admin xử lý.
                </p>
              )}
          </div>
        )}

        {student.devices.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            Chưa có thiết bị đang hoạt động.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {student.devices.map((device) => (
              <div
                key={device.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 p-3"
              >
                <div className="text-sm">
                  <p className="font-mono text-slate-800">
                    {device.deviceId}
                    {device.isDuplicateDeviceId && (
                      <span className="ml-2 font-sans text-xs font-semibold text-rose-700">
                        ⚠ Device ID trùng
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    {device.model ?? device.platform} · {device.trustStatus}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {actorRole === 'organizer' && (
                    <span className="text-[11px] font-medium text-slate-500">
                      {used}/{limit} lượt
                    </span>
                  )}
                  {device.trustStatus !== 'TRUSTED' &&
                    sessionOpen &&
                    sessionId !== undefined && (
                      <button
                        type="button"
                        disabled={!organizerCanManage || busyKey !== null}
                        onClick={() =>
                          openReasonAction({
                            title: 'Tin cậy thiết bị trong phiên',
                            description: 'Nhập lý do miễn attestation một lượt cho phiên hiện tại.',
                            submitLabel: 'Tin cậy phiên này',
                            onSubmit: (note) =>
                              runAction(
                                `trust-${device.id}`,
                                () =>
                                  deviceTrustApi.updateSectionDeviceTrust(
                                    sectionId,
                                    device.id,
                                    'TRUSTED',
                                    note,
                                    sessionId,
                                  ),
                                'Đã cấp ngoại lệ tin cậy cho phiên hiện tại.',
                              ),
                          })
                        }
                        className="rounded border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700 disabled:opacity-50"
                      >
                        Tin cậy phiên này
                      </button>
                    )}
                  {device.trustStatus !== 'BLOCKED' && (
                    <button
                      type="button"
                      disabled={!organizerCanManage || busyKey !== null}
                      onClick={() =>
                        openReasonAction({
                          title: 'Khóa thiết bị',
                          description: `Nhập lý do khóa thiết bị của ${student.userCode}.`,
                          submitLabel: 'Khóa thiết bị',
                          onSubmit: (note) =>
                            runAction(
                              `block-${device.id}`,
                              () =>
                                deviceTrustApi.updateSectionDeviceTrust(
                                  sectionId,
                                  device.id,
                                  'BLOCKED',
                                  note,
                                ),
                              'Đã khóa thiết bị.',
                            ),
                        })
                      }
                      className="rounded border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-50"
                    >
                      Khóa
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      !organizerCanManage ||
                      busyKey !== null ||
                      (actorRole === 'organizer' && !hasChangeAllowance)
                    }
                    onClick={() =>
                      openReasonAction({
                        title: 'Reset thiết bị',
                        description: `Nhập lý do reset thiết bị của ${student.userCode}.`,
                        submitLabel: 'Reset thiết bị',
                        onSubmit: (note) =>
                          runAction(
                            `reset-${device.id}`,
                            () =>
                              deviceTrustApi.resetSectionDevice(
                                sectionId,
                                device.id,
                                note,
                              ),
                            'Đã reset thiết bị.',
                          ),
                      })
                    }
                    className="rounded border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-700 disabled:opacity-50"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    disabled={
                      !organizerCanManage ||
                      busyKey !== null ||
                      (actorRole === 'organizer' && !hasChangeAllowance)
                    }
                    onClick={() => {
                      const newDeviceId = window.prompt('Mã định danh thiết bị mới:');
                      if (newDeviceId === null || !newDeviceId.trim()) return;
                      openReasonAction({
                        title: 'Thay thiết bị',
                        description: `Nhập lý do thay thiết bị của ${student.userCode}.`,
                        submitLabel: 'Thay thiết bị',
                        onSubmit: (note) =>
                          runAction(
                            `replace-${device.id}`,
                            () =>
                              deviceTrustApi.replaceSectionDevice(
                                sectionId,
                                device.id,
                                { newDeviceId: newDeviceId.trim(), note },
                              ),
                            'Đã thay thế thiết bị.',
                          ),
                      });
                    }}
                    className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Thay thiết bị
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-bold text-slate-900">Thiết bị sinh viên</h2>
          <p className="mt-1 text-sm text-slate-500">
            Trạng thái thiết bị và yêu cầu gắn thiết bị của sinh viên trong lớp.
          </p>
        </div>
      </div>
      {!organizerCanManage && actorRole === 'organizer' && (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p>
            Giảng viên hiện chỉ có thể xem thiết bị. Gửi yêu cầu tới Admin để
            bật quyền quản lý thiết bị cho lớp này.
          </p>
          {delegationRequest?.status === 'PENDING' ? (
            <p className="mt-2 font-semibold">
              Yêu cầu đã gửi ngày{' '}
              {new Date(delegationRequest.createdAt).toLocaleString('vi-VN')};
              đang chờ Admin xử lý.
            </p>
          ) : (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                openReasonAction({
                  title: 'Yêu cầu bật ủy quyền thiết bị',
                  description:
                    'Mô tả ngắn lý do lớp cần giảng viên xử lý yêu cầu thiết bị. Yêu cầu sẽ được gửi tới Admin để xem xét.',
                  submitLabel: 'Gửi yêu cầu',
                  onSubmit: submitDelegationRequest,
                })
              }
              className="mt-2 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {delegationRequest?.status === 'REJECTED'
                ? 'Gửi lại yêu cầu'
                : 'Gửi yêu cầu bật ủy quyền tới Admin'}
            </button>
          )}
          {delegationRequest?.status === 'REJECTED' &&
            delegationRequest.reviewerNote && (
              <p className="mt-2 text-xs">
                Phản hồi Admin: {delegationRequest.reviewerNote}
              </p>
            )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <label className="relative block w-full sm:max-w-sm">
          <span className="sr-only">
            Tìm sinh viên hoặc thiết bị
          </span>
          <MdSearch
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Tìm MSSV, tên hoặc Device ID..."
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
          />
        </label>
        <span className="text-xs text-slate-500">
          {filteredStudents.length.toLocaleString('vi-VN')} kết quả · 10 mục/trang
        </span>
      </div>
      {organizerCanManage && pendingRequests.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-amber-950">
            <input
              type="checkbox"
              checked={allPendingSelected}
              onChange={(event) =>
                setSelectedRequestIds((current) =>
                  event.target.checked
                    ? [
                        ...new Set([
                          ...current,
                          ...selectablePendingRequestIds,
                        ]),
                      ].slice(0, MAX_BATCH_REQUESTS)
                    : current.filter(
                        (id) => !selectablePendingRequestIds.includes(id),
                      ),
                )
              }
              disabled={busyKey !== null}
              className="h-4 w-4 accent-emerald-700"
            />
            Chọn yêu cầu đang chờ trong kết quả hiện tại (tối đa{' '}
            {MAX_BATCH_REQUESTS})
          </label>
          <span className="text-xs text-amber-900">
            Đã chọn {selectedPendingRequestIds.length}
          </span>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              disabled={!selectedPendingRequestIds.length || busyKey !== null}
              onClick={() =>
                openReasonAction({
                  title: 'Duyệt hàng loạt yêu cầu thiết bị',
                  description: `Xác nhận duyệt ${selectedPendingRequestIds.length} yêu cầu đang chọn. Mỗi mục sẽ được xử lý và ghi audit riêng; kết quả sẽ được báo theo từng yêu cầu.`,
                  submitLabel: 'Duyệt các mục đã chọn',
                  onSubmit: (note) => handleBatchReview('approve', note),
                })
              }
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Duyệt đã chọn
            </button>
            <button
              type="button"
              disabled={!selectedPendingRequestIds.length || busyKey !== null}
              onClick={() =>
                openReasonAction({
                  title: 'Từ chối hàng loạt yêu cầu thiết bị',
                  description: `Xác nhận từ chối ${selectedPendingRequestIds.length} yêu cầu đang chọn. Mỗi mục sẽ được xử lý và ghi audit riêng; kết quả sẽ được báo theo từng yêu cầu.`,
                  submitLabel: 'Từ chối các mục đã chọn',
                  onSubmit: (note) => handleBatchReview('reject', note),
                })
              }
              className="rounded-md border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Từ chối đã chọn
            </button>
          </div>
        </div>
      )}
      <div className="mt-3 max-h-[640px] space-y-3 overflow-y-auto overscroll-contain pr-2">
        {loading ? (
          <p className="text-sm text-slate-500">Đang tải thiết bị…</p>
        ) : data?.students.length ? (
          pageStudents.length ? (
            pageStudents.map(renderStudent)
          ) : (
            <p className="rounded-lg bg-slate-50 p-6 text-center text-sm text-slate-500">
              Không tìm thấy sinh viên hoặc thiết bị phù hợp.
            </p>
          )
        ) : (
          <p className="text-sm text-slate-500">Lớp chưa có sinh viên ghi danh.</p>
        )}
      </div>
      {!loading && filteredStudents.length > 0 && (
        <footer className="mt-3 flex flex-col gap-3 border-t border-slate-200 pt-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>
            Hiển thị {pageStart + 1}–
            {Math.min(
              pageStart + SECTION_DEVICE_PAGE_SIZE,
              filteredStudents.length,
            )}{' '}
            trên {filteredStudents.length.toLocaleString('vi-VN')} kết quả
          </span>
          {pageCount > 1 && (
            <nav
              aria-label="Phân trang danh sách thiết bị"
              className="flex items-center justify-end gap-1"
            >
              <button
                type="button"
                onClick={() => setPage(currentPage - 1)}
                disabled={currentPage === 1}
                aria-label="Trang trước"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <MdChevronLeft aria-hidden="true" className="h-4 w-4" />
              </button>
              {pageNumbers.map((pageNumber, index) =>
                pageNumber === 'ellipsis' ? (
                  <span
                    key={`ellipsis-${index}`}
                    aria-hidden="true"
                    className="px-1 text-slate-400"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={pageNumber}
                    type="button"
                    onClick={() => setPage(pageNumber)}
                    aria-current={
                      currentPage === pageNumber ? 'page' : undefined
                    }
                    className={`h-8 min-w-8 rounded-md px-2 font-semibold transition ${
                      currentPage === pageNumber
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-emerald-50'
                    }`}
                  >
                    {pageNumber}
                  </button>
                ),
              )}
              <button
                type="button"
                onClick={() => setPage(currentPage + 1)}
                disabled={currentPage === pageCount}
                aria-label="Trang sau"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <MdChevronRight aria-hidden="true" className="h-4 w-4" />
              </button>
            </nav>
          )}
        </footer>
      )}
      <ReasonModal
        isOpen={reasonAction !== null}
        title={reasonAction?.title ?? ''}
        description={reasonAction?.description ?? ''}
        minimumLength={requiredNoteLength}
        submitLabel={reasonAction?.submitLabel ?? 'Xác nhận'}
        onClose={() => setReasonAction(null)}
        onSubmit={(note) =>
          reasonAction ? reasonAction.onSubmit(note) : Promise.resolve(false)
        }
      />
    </section>
  );
}
