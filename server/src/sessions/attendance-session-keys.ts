export const criteriaKeyFor = (sessionId: number) =>
  `attendance:session:${sessionId}:criteria`;

export const rosterInitializedKeyFor = (sessionId: number) =>
  `attendance:session:${sessionId}:roster-initialized`;

export const closedKeyFor = (sessionId: number) =>
  `attendance:session:${sessionId}:closed`;
