export function occurrences(
  openAt: string,
  closeAt: string,
  end: string,
  days: number[],
) {
  const start = new Date(openAt),
    close = new Date(closeAt),
    last = new Date(end + 'T23:59:59');
  const result: { openAt: string; closeAt: string }[] = [];
  if (!days.length || !Number.isFinite(close.getTime())) return result;
  for (
    ;
    start <= last;
    start.setDate(start.getDate() + 1), close.setDate(close.getDate() + 1)
  ) {
    if (days.includes(start.getDay()))
      result.push({
        openAt: start.toISOString(),
        closeAt: close.toISOString(),
      });
    if (result.length > 366) break;
  }
  return result;
}
