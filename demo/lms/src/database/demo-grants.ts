import type { PermissionGrant } from "../integration/attendance-grants.ts";
const profile = { permission: "user.read", scope: "own" } as const;
export const demoGrants = {
  checkIn: [profile, { permission: "session.mine", scope: "own" }, {
    permission: "attendance.checkin",
    scope: "own",
  }],
  manageSessions: [
    profile,
    { permission: "session.create", scope: "own" },
    { permission: "session.read", scope: "own" },
    { permission: "record.read", scope: "own" },
    { permission: "session.cancel", scope: "own" },
    { permission: "analytics.read", scope: "own" },
  ],
  reports: [profile, { permission: "session.read", scope: "all" }, {
    permission: "record.read",
    scope: "all",
  }, { permission: "analytics.read", scope: "all" }],
} satisfies Record<string, PermissionGrant[]>;
