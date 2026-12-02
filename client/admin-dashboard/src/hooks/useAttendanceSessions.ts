import { useCallback, useEffect, useState } from 'react';

import type { AttendanceSessionResponse } from '@gps-attendance/shared';

import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import type { CreateSessionFormData } from '../components/CreateSessionModal';

interface UseAttendanceSessionsOptions {
  scope?: 'all' | 'created-by-me';
}

export const useAttendanceSessions = ({
  scope = 'all',
}: UseAttendanceSessionsOptions = {}) => {
  const [sessions, setSessions] = useState<AttendanceSessionResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown | null>(null);

  const loadSessions = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data =
        scope === 'created-by-me'
          ? await attendanceSessionsApi.getCreatedByMe()
          : await attendanceSessionsApi.getAll();
      setSessions(data);
    } catch (loadError) {
      setError(loadError);
    } finally {
      setIsLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const createSession = async (data: CreateSessionFormData) => {
    const created = await attendanceSessionsApi.create(data);

    console.log('[createSession] response nhận được:', created);

    if (!created || typeof created.id !== 'number') {
      throw new Error('Server không trả về dữ liệu session hợp lệ sau khi tạo');
    }

    setSessions((prev) => [created, ...prev]);
    return created;
  };

  const closeSession = async (id: number) => {
    const updated = await attendanceSessionsApi.close(id);
    setSessions((prev) =>
      prev.map((session) => (session.id === id ? { ...session, ...updated, status: 'closed' } : session)),
    );
  };

  const deleteSession = async (id: number) => {
    await attendanceSessionsApi.remove(id);
    setSessions((prev) => prev.filter((session) => session.id !== id));
  };

  return {
    sessions,
    isLoading,
    error,
    createSession,
    closeSession,
    deleteSession,
    reload: loadSessions,
  };
};
