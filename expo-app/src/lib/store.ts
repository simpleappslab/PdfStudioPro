import {useSyncExternalStore} from 'react';

/** A value that screens can watch. Small on purpose: the app has a handful of these. */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  return {
    get: () => value,
    set(next: T | ((now: T) => T)) {
      value = typeof next === 'function' ? (next as (now: T) => T)(value) : next;
      listeners.forEach(listener => listener());
    },
    subscribe,
    useValue: () => useSyncExternalStore(subscribe, () => value, () => value),
  };
}
