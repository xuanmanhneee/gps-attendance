export const criteriaKeyFor = (sessionId: number) =>
  `attendance:session:${sessionId}:criteria`;

export const rosterInitializedKeyFor = (sessionId: number) =>
  `attendance:session:${sessionId}:roster-initialized`;

export const closedKeyFor = (sessionId: number) =>
  `attendance:session:${sessionId}:closed`;
export const bufferKeyFor = (sessionId: number) => `attendance:buffer:${sessionId}`;
export const reviewKeyFor = (sessionId: number) => `attendance:review:${sessionId}`;
