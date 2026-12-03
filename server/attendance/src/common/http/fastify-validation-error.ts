export interface FastifyValidationError extends Error {
  statusCode: 400;
  code: 'FST_ERR_VALIDATION';
}

export function isFastifyValidationError(
  error: unknown,
): error is FastifyValidationError {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { statusCode?: unknown; code?: unknown };
  return (
    candidate.statusCode === 400 &&
    candidate.code === 'FST_ERR_VALIDATION' &&
    error instanceof Error
  );
}
