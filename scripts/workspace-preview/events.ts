const listeners = new Map<string, Set<(event: { payload: unknown }) => void>>();
export async function listen<T>(name: string, callback: (event: { payload: T }) => void) {
  const handlers = listeners.get(name) ?? new Set();
  const handler = callback as (event: { payload: unknown }) => void;
  handlers.add(handler);
  listeners.set(name, handlers);
  return () => {
    handlers.delete(handler);
  };
}
export function emitPreview(name: string, payload: unknown) {
  listeners.get(name)?.forEach((callback) => callback({ payload }));
}
