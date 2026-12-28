export function stableJsonStringify(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(normalize);
    if (typeof item !== 'object' || item === null) return item;

    return Object.fromEntries(
      Object.entries(item)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalize(child)]),
    );
  };
  const serialized = JSON.stringify(normalize(value));
  if (serialized === undefined) {
    throw new Error('Value cannot be serialized as JSON');
  }
  return serialized;
}
