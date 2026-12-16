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
    className={`inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#465fff] px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#3641d9] ${className}`}
  >
    {Icon && <Icon aria-hidden="true" className="text-[15px]" />}
    {label}
  </button>
);
