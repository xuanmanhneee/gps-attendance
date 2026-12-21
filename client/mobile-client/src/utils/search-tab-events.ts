type SearchTabListener = () => void;

const listeners = new Set<SearchTabListener>();
let pendingActivation = false;

export function emitSearchTabActivation(): void {
  pendingActivation = true;
  listeners.forEach((listener) => listener());
}

export function subscribeSearchTabActivation(
  listener: SearchTabListener,
): () => void {
  listeners.add(listener);
  if (pendingActivation) {
    pendingActivation = false;
    listener();
  }
  return () => listeners.delete(listener);
}
