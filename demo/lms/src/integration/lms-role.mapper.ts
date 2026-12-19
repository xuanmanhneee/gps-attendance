import {
  grantKey,
  type PermissionGrant,
  validGrants,
} from "../../../../packages/shared/src/api/permissions/catalog.ts";
import type { LmsUser } from "../database/lms.repository.ts";
export type {
  PermissionGrant,
  UserPermissions,
} from "../../../../packages/shared/src/api/permissions/catalog.ts";

const profile = { permission: "user.read", scope: "own" } as const;
export const presets = {
  student: [profile, { permission: "session.mine", scope: "own" }, {
    permission: "attendance.checkin",
    scope: "own",
  }],
  lecturer: [
    profile,
    { permission: "session.create", scope: "own" },
    { permission: "session.read", scope: "own" },
    { permission: "record.read", scope: "own" },
    { permission: "session.cancel", scope: "own" },
    { permission: "analytics.read", scope: "own" },
  ],
  admin: [profile, { permission: "session.read", scope: "all" }, {
    permission: "record.read",
    scope: "all",
  }, { permission: "analytics.read", scope: "all" }],
} satisfies Record<LmsUser["role"], PermissionGrant[]>;
export const choices = [
  ...new Map(Object.values(presets).flat().map((g) => [grantKey(g), g]))
    .values(),
];
export function validSelection(value: unknown): value is PermissionGrant[] {
  return validGrants(value) &&
    value.every((g) => choices.some((c) => grantKey(c) === grantKey(g)));
}
export function sameGrants(left: PermissionGrant[], right: unknown) {
  return validGrants(right) && left.length === right.length &&
    left.every((g) => right.some((r) => grantKey(g) === grantKey(r)));
}
export type AttendanceUser = Pick<LmsUser, "code" | "fullname" | "unitCode">;
export function mapLmsUserToAttendance(
  { code, fullname, unitCode }: LmsUser,
): AttendanceUser {
  return { code, fullname, unitCode };
}
