import { useRef, useState, type FormEvent } from 'react';
import type {
  AttendanceParticipantResponse,
  AttendanceStatus,
} from '@gps-attendance/shared';

import { Dialog } from '../ui/Dialog';

interface AttendanceStatusOverrideDialogProps {
  participant: AttendanceParticipantResponse;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (status: AttendanceStatus, reason: string) => Promise<void>;
}

const statusOptions: Array<{ value: AttendanceStatus; label: string }> = [
  { value: 'present', label: 'Có mặt' },
  { value: 'late', label: 'Đi muộn' },
  { value: 'excused', label: 'Có phép' },
  { value: 'absent', label: 'Vắng' },
];

export const AttendanceStatusOverrideDialog = ({
  participant,
  isSubmitting,
  onClose,
  onSubmit,
}: AttendanceStatusOverrideDialogProps) => {
  const [status, setStatus] = useState(participant.status);
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const statusRef = useRef<HTMLSelectElement>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5 || trimmedReason.length > 500) {
      setValidationError('Lý do phải dài từ 5 đến 500 ký tự.');
      return;
    }
    setValidationError(null);
    await onSubmit(status, trimmedReason);
  };

  return (
    <Dialog
      ariaLabel={`Cập nhật trạng thái ${participant.user.fullname}`}
      canClose={!isSubmitting}
      onClose={onClose}
      initialFocusRef={statusRef}
      panelClassName="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="p-6">
        <h2 className="text-lg font-bold text-ink">Sửa trạng thái điểm danh</h2>
        <p className="mt-1 text-sm text-muted">
          {participant.user.fullname} ({participant.user.code})
        </p>

        <label className="mt-5 block text-sm font-semibold text-ink">
          Trạng thái
          <select
            ref={statusRef}
            value={status}
            onChange={(event) => {
              const selected = statusOptions.find(
                (option) => option.value === event.target.value,
              );
              if (selected) setStatus(selected.value);
            }}
            disabled={isSubmitting}
            className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          >
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-4 block text-sm font-semibold text-ink">
          Lý do (bắt buộc, 5–500 ký tự)
          <textarea
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setValidationError(null);
            }}
            maxLength={500}
            rows={4}
            required
            disabled={isSubmitting}
            className="mt-1.5 w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          />
        </label>
        {validationError && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {validationError}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isSubmitting || reason.trim().length < 5}
            className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Đang lưu…' : 'Lưu thay đổi'}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
