import type { IconType } from 'react-icons';

type PrimaryButtonProps = {
  label: string;
  icon?: IconType;
  onClick?: () => void;
  /** Dùng cho modal/nút chỉ hiển thị khi vai trò hiện tại có quyền gọi API. */
  type?: 'button' | 'submit';
  className?: string;
};

export const PrimaryButton = ({
  label,
  icon: Icon,
  onClick,
  type = 'button',
  className = '',
}: PrimaryButtonProps) => (
  <button
    type={type}
    onClick={onClick}
    className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 text-[13.5px] font-medium text-white shadow-xs transition-all hover:bg-accent-strong active:scale-[0.98] ${className}`}
  >
    {Icon && <Icon aria-hidden="true" className="text-[16px]" />}
    {label}
  </button>
);
