export function runtimeSource() {
  const source = Number(process.env.ATTENDANCE_SOURCE_ID ?? 1);
  if (!Number.isSafeInteger(source) || source < 1 || source > 2147483647)
    throw new Error('Invalid source');
  return source;
}
