import { serverNow } from '@gps-attendance/shared';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Trả về "now", tự cập nhật đúng lúc một mốc trong `boundaries` (chuỗi ISO)
 * trôi qua và khi app quay về foreground.
 */
export function useNow(boundaries: string[]): number {
  const [now, setNow] = useState(() => serverNow());
  const key = boundaries.join('|');

  useEffect(() => {
    const t = serverNow();
    const next = key
      .split('|')
      .map((b) => Date.parse(b))
      .filter((b) => b > t)
      .sort((a, b) => a - b)[0];

    if (next === undefined) return;

    const id = setTimeout(
      () => setNow(serverNow()),
      Math.min(next - t + 50, 2 ** 31 - 1),
    );
    return () => clearTimeout(id);
  }, [key, now]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setNow(serverNow());
    });
    return () => sub.remove();
  }, []);

  return now;
}
