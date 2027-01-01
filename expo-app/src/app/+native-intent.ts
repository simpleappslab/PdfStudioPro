import {takeIncoming} from '@/lib/incoming';

/** A PDF opened from another app arrives as its address. It is added first, and Files is shown meanwhile. */
export function redirectSystemPath({path}: {path: string; initial: boolean}) {
  return takeIncoming(path) ? '/' : path;
}
