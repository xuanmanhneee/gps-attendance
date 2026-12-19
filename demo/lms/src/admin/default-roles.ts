import type { PermissionGrant } from "../integration/attendance-grants.ts";
import type { LmsUser } from "../database/lms.repository.ts";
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
