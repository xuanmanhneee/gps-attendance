import {
  PermissionScopes,
  isPermissionGrant,
  type PermissionGrant,
} from '@gps-attendance/shared';
import { runAs, withAssignment } from '../../src/permissions/policy';
import type { PermissionRepository } from '../../src/permissions/permission.repository';

export function actor(userId: number, grants: PermissionGrant[] = []) {
  return {
    userId,
    username: 'fixture',
    sourceId: 1,
    permissions: [] as string[],
    grants,
  };
}

// Fixture nghiệp vụ không kiểm tra phân quyền. Các ca kiểm tra quyền truyền grant cụ thể.
const fixture = Object.entries(PermissionScopes)
  .flatMap(([permission, scopes]) =>
    scopes.map((scope) => ({ permission, scope })),
  )
  .filter(isPermissionGrant) as PermissionGrant[];

// Các test nghiệp vụ cũ truyền ID người gọi ở các vị trí khác nhau.
export function authenticated<T extends object>(service: T, userId = 1): T {
  const repository = {
    sourceId: 1,
    visible: async () => true,
  } as unknown as PermissionRepository;
  return new Proxy(service, {
    get(target, key) {
      const method = Reflect.get(target, key);
      if (typeof method !== 'function') return method;
      return (...args: any[]) => {
        const review =
          ['resolveReviewRecord', 'resolveReview', 'trustFromReview'].includes(
            String(key),
          ) && typeof args[2] !== 'number';
        if (key === 'getDetail' || key === 'query')
          return runAs(key === 'query' ? args[0] : args[1], repository, () =>
            method.apply(target, args),
          );
        const index: Record<string, number> = {
          register: 0,
          submit: 0,
          getMySessions: 0,
          listReviewHistory: 0,
          checkIn: 1,
          issueChallenge: 1,
          updateTrust: 1,
          resetDevice: 1,
          replaceDevice: 1,
          trustFromReview: 1,
          listReviewCandidates: 1,
          resolveReview: review ? 3 : 2,
          resolveReviewRecord: 3,
          correct: 2,
        };
        const id =
          args[0]?.actorId ??
          args[0]?.userId ??
          args[index[String(key)]] ??
          userId;
        return runAs(actor(id, fixture), repository, () =>
          review
            ? withAssignment(
                {
                  createdBy: id,
                  id: key === 'trustFromReview' ? args[2].sessionId : args[0],
                },
                ['review.decide', 'device.trustFromReview'],
                () => method.apply(target, args),
              )
            : method.apply(target, args),
        );
      };
    },
  });
}
