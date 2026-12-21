import { useEffect, useState, type FormEvent } from 'react';

interface ReasonModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  minimumLength: number;
  submitLabel: string;
  choiceLabel?: string;
  choices?: Array<{ value: string; label: string }>;
  defaultChoice?: string;
  onClose: () => void;
  onSubmit: (note: string, choice?: string) => Promise<boolean>;
}

export const ReasonModal = ({
  isOpen,
  title,
  description,
  minimumLength,
  submitLabel,
  choiceLabel,
  choices,
  defaultChoice,
  onClose,
  onSubmit,
}: ReasonModalProps) => {
  const [note, setNote] = useState('');
  const [choice, setChoice] = useState(defaultChoice ?? choices?.[0]?.value ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setNote('');
      setChoice(defaultChoice ?? choices?.[0]?.value ?? '');
    }
  }, [choices, defaultChoice, isOpen, title]);

  if (!isOpen) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = note.trim();
    if (trimmed.length < minimumLength || isSubmitting) return;

    setIsSubmitting(true);
    try {
      if (await onSubmit(trimmed, choice || undefined)) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="reason-modal-title"
        onSubmit={handleSubmit}
        className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5 shadow-xl"
      >
        <div>
          <h2 id="reason-modal-title" className="text-lg font-semibold text-slate-900">
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-600">{description}</p>
        </div>
        {choices && choices.length > 0 && (
          <label className="block text-sm font-medium text-slate-700">
            {choiceLabel ?? 'Lý do xử lý'}
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
            >
              {choices.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-sm font-medium text-slate-700">
          Lý do
          <textarea
            autoFocus
            required={minimumLength > 0}
            minLength={minimumLength || undefined}
            maxLength={500}
            rows={4}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="mt-1 w-full resize-y rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
          />
          <span className="mt-1 block text-xs text-slate-500">
            {minimumLength > 0
              ? `Nhập ít nhất ${minimumLength} ký tự.`
              : 'Có thể để trống.'}
          </span>
        </label>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={
              isSubmitting || note.trim().length < minimumLength
            }
            className="h-10 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Đang lưu…' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
