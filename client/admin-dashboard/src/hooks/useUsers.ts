import { useCallback, useEffect, useState } from 'react';

import { usersApi } from '../api/users.api';
import type {
  AdminUser,
  CreateAccountWithUserRequest,
} from '../types/admin-user';

export type UseUsersResult = {
  users: AdminUser[];
  isLoading: boolean;
  error: Error | null;
  reload: () => Promise<void>;
  createAccountWithUser: (
    request: CreateAccountWithUserRequest,
  ) => Promise<AdminUser>;
};

const toError = (value: unknown): Error =>
  value instanceof Error ? value : new Error('Unable to load users');

export const useUsers = (): UseUsersResult => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const reload = useCallback(async (fresh = true) => {
    setIsLoading(true);
    try {
      const data = await usersApi.getAll(fresh);
      setUsers(Array.isArray(data) ? [...data] : []);
      setError(null);
    } catch (value) {
      setUsers([]);
      setError(toError(value));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload(false);
  }, [reload]);

  const createAccountWithUser = useCallback(
    async (request: CreateAccountWithUserRequest) => {
      const result = await usersApi.createAccountWithUser(request);
      if (!result?.user || typeof result.user.id !== 'number') {
        throw new Error('Server returned an invalid user after creation');
      }
      await reload();
      return result.user;
    },
    [reload],
  );

  return { users, isLoading, error, reload, createAccountWithUser };
};
