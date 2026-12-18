import {
  MdCheck,
  MdClose,
  MdErrorOutline,
  MdInfoOutline,
  MdWarningAmber,
} from 'react-icons/md';
import {
  Slide,
  ToastContainer,
  type CloseButtonProps,
  type IconProps,
} from 'react-toastify';

import { useTheme } from '../../hooks/useTheme';

const renderToastIcon = ({ type }: IconProps) => {
  switch (type) {
    case 'success':
      return (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-positive-soft text-positive">
          <MdCheck aria-hidden="true" className="text-[16px]" />
        </span>
      );
    case 'error':
      return (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-danger-soft text-danger">
          <MdErrorOutline aria-hidden="true" className="text-[16px]" />
        </span>
      );
    case 'warning':
      return (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-warning-soft text-warning">
          <MdWarningAmber aria-hidden="true" className="text-[16px]" />
        </span>
      );
    case 'info':
      return (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <MdInfoOutline aria-hidden="true" className="text-[16px]" />
        </span>
      );
    default:
      return null;
  }
};

const ToastCloseButton = ({ closeToast }: CloseButtonProps) => (
  <button
    type="button"
    onClick={closeToast}
    aria-label="Close"
    className="grid size-6 shrink-0 place-items-center self-center rounded-md text-muted-soft transition-colors hover:bg-surface-subtle hover:text-ink"
  >
    <MdClose aria-hidden="true" className="text-[15px]" />
  </button>
);

export const AppToastContainer = () => {
  const { resolvedTheme } = useTheme();

  return (
    <ToastContainer
      position="top-right"
      autoClose={3200}
      newestOnTop
      closeOnClick
      pauseOnFocusLoss={false}
      draggable
      transition={Slide}
      theme={resolvedTheme}
      icon={renderToastIcon}
      closeButton={ToastCloseButton}
      toastClassName="app-toast"
    />
  );
};
