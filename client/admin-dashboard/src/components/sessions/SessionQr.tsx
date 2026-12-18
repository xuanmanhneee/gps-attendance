import { createPortal } from 'react-dom';
import { Dialog } from '../ui/Dialog';
import { serverNow } from '@gps-attendance/shared';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { attendanceSessionsApi } from '../../api/attendance-sessions.api';
import { useLocale } from '../../hooks/useLocale';

export function SessionQr({
  canShow,
  canClose,
  id,
  closeAt,
  summary,
  onShow,
  open,
  refresh,
}: {
  canShow: boolean;
  canClose: boolean;
  id: number;
  closeAt: string;
  onShow: () => void;
  open: boolean;
  summary: { present: number; late: number; pending: number; total: number };
  refresh: () => Promise<void>;
}) {
  const [visible, setVisible] = useState(false);
  const [expires, setExpires] = useState(0);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!visible) return;
    const clock = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(clock);
  }, [visible]);

  const [token, setToken] = useState('');
  const [error, setError] = useState(false);
  const vi = useLocale().locale === 'vi';
  useEffect(() => {
    if (!visible || !open) return;
    let active = true;
    let timer: number;
    let generation = 0;
    async function rotate() {
      const current = ++generation;
      setToken('');
      if (serverNow() >= Date.parse(closeAt)) {
        void refresh();
        return;
      }
      try {
        const qr = await attendanceSessionsApi.qr(id);
        if (!active || generation !== current) return;
        const remaining = Date.parse(qr.expiresAt) - serverNow();
        if (remaining <= 0) {
          setError(true);
          return;
        }
        setNow(serverNow());
        setExpires(Math.min(Date.parse(closeAt), Date.parse(qr.expiresAt)));
        setToken(qr.token);
        setError(false);
        timer = window.setTimeout(
          rotate,
          Math.min(remaining, Date.parse(closeAt) - serverNow()),
        );
      } catch {
        if (active && generation === current) {
          setError(true);
          void refresh();
        }
      }
    }
    const resume = () => {
      window.clearTimeout(timer);
      void rotate();
    };
    window.addEventListener('online', resume);
    window.addEventListener('focus', resume);
    void rotate();
    return () => {
      window.removeEventListener('online', resume);
      window.removeEventListener('focus', resume);
      active = false;
      window.clearTimeout(timer);
    };
  }, [visible, open, id, closeAt, refresh]);
  if (!open && !visible) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm font-semibold">
      {canShow && (
        <button
          type="button"
          className="rounded-lg bg-accent-strong px-4 py-2 text-white"
          onClick={() => {
            setToken('');
            setError(false);
            if (!visible) onShow();
            setVisible(!visible);
          }}
        >
          {visible ? (vi ? 'Ẩn QR' : 'Hide QR') : vi ? 'Hiện QR' : 'Show QR'}
        </button>
      )}
      {canClose && (
        <button
          type="button"
          className="rounded-lg border border-line px-4 py-2"
          onClick={async () => {
            if (
              !window.confirm(
                vi
                  ? 'Đóng ngay và giữ kết quả? Bạn còn 10 phút để duyệt.'
                  : 'Close now and keep results? Reviews remain open for 10 minutes.',
              )
            )
              return;
            try {
              await attendanceSessionsApi.close(id);
              setVisible(false);
              await refresh();
            } catch {
              window.alert(
                vi ? 'Không thể đóng phiên' : 'Unable to close session',
              );
            }
          }}
        >
          {vi ? 'Đóng ngay' : 'Close now'}
        </button>
      )}
      {visible &&
        createPortal(
          <Dialog
            ariaLabel="QR"
            canClose
            onClose={() => setVisible(false)}
            panelClassName="h-full"
          >
            <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-4 bg-white text-xl text-black">
              <button onClick={() => setVisible(false)}>
                {vi ? 'Thoát trình chiếu' : 'Exit presentation'}
              </button>
              <p>
                {summary.present + summary.late}/{summary.total} ·{' '}
                {vi ? 'Chờ duyệt' : 'Pending'} {summary.pending}
              </p>
              {!open || now >= Date.parse(closeAt) ? (
                vi ? (
                  'Phiên đã dừng'
                ) : (
                  'Session ended'
                )
              ) : token && expires > now ? (
                <>
                  <QRCodeSVG
                    value={token}
                    size={640}
                    style={{ width: 'min(90vw,65vh)', height: 'auto' }}
                    marginSize={4}
                    title="QR"
                  />
                  <p>{Math.ceil((expires - now) / 1000)} s</p>
                </>
              ) : error ? (
                vi ? (
                  'Không lấy được mã. Hãy ẩn rồi mở lại QR.'
                ) : (
                  'Unable to load. Reopen QR to retry.'
                )
              ) : (
                '…'
              )}
            </div>
          </Dialog>,
          document.body,
        )}
    </div>
  );
}
