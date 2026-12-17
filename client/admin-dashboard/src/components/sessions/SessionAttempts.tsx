import { useEffect, useState } from 'react';
import { activityApi } from '../../api/activity.api';
import type {
  ActivityPage,
  AttendanceSessionDetailResponse,
} from '@gps-attendance/shared';
import { useLocale } from '../../hooks/useLocale';

export function SessionAttempts({
  session,
}: {
  session: AttendanceSessionDetailResponse;
}) {
  const vi = useLocale().locale === 'vi';
  const [expanded, setExpanded] = useState(false);
  const [participantId, select] = useState('');
  const [revision, reload] = useState(0);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ActivityPage | null>();
  const id = session.id;
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    const load = () =>
      void activityApi
        .list(page, {
          participantId,
          sessionId: String(id),
          account: '',
          device: '',
          from: '',
          until: '',
          action: '',
        })
        .then(
          (value) => {
            if (active) setData(value);
          },
          () => {
            if (active) setData(null);
          },
        );
    load();
    const timer =
      page === 1 && session.status === 'open'
        ? setInterval(load, 5000)
        : undefined;
    return () => {
      clearInterval(timer);
      active = false;
    };
  }, [participantId, page, id, revision, expanded, session.status]);
  const row = session.participants.find(
    (item) => String(item.user.id) === participantId,
  );
  return (
    <details
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="p-4 text-sm"
    >
      <summary className="cursor-pointer font-bold">
        {vi ? 'Lịch sử từng lần thử' : 'Attempt history'}
      </summary>
      <select
        className="my-3 rounded border border-line bg-surface p-2"
        value={participantId}
        onChange={(e) => {
          select(e.target.value);
          setPage(1);
          setData(undefined);
        }}
      >
        <option value="">
          {vi ? 'Hoạt động mới nhất' : 'Latest activity'}
        </option>
        {session.participants.map(({ user }) => (
          <option key={user.id} value={user.id}>
            {user.code} · {user.fullname}
          </option>
        ))}
      </select>
      {expanded && (
        <>
          {row && (
            <p>
              {vi ? 'Kết quả hiện tại' : 'Current result'} ·{' '}
              {row.reviewState ?? row.status}
            </p>
          )}
          <button
            onClick={() => {
              setPage(1);
              reload((v) => v + 1);
            }}
          >
            {vi ? 'Làm mới lịch sử' : 'Refresh history'}
          </button>
          {data ? (
            <>
              {!data.items.length && (vi ? 'Chưa có lượt gửi' : 'No attempts')}
              {data.items.map((item) => (
                <p key={item.id} className="border-b border-line py-2">
                  {new Date(item.createdAt).toLocaleString()} · {item.actor} ·{' '}
                  {item.action} · {item.reason}
                </p>
              ))}
              <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                ←
              </button>{' '}
              {page}{' '}
              <button
                disabled={!data.hasMore}
                onClick={() => setPage(page + 1)}
              >
                →
              </button>
            </>
          ) : data === null ? (
            vi ? (
              'Lỗi tải lịch sử'
            ) : (
              'History unavailable'
            )
          ) : (
            '…'
          )}
        </>
      )}
    </details>
  );
}
