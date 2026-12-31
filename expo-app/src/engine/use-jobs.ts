import {useEffect, useRef} from 'react';

import type {HostProps} from './types';

/** Runs waiting jobs one at a time inside the web view and reports each result to the app. */
export function useJobs({tick, take, finish}: HostProps, ops: Record<string, (args: any) => Promise<unknown>>) {
  const busy = useRef(false);
  const again = useRef(false);
  useEffect(() => {
    again.current = true;
    if (busy.current) return;
    busy.current = true;
    (async () => {
      while (again.current) {
        again.current = false;
        for (let job = await take(); job; job = await take()) {
          try {
            const result = await ops[job.op](JSON.parse(job.args));
            await finish(job.key, JSON.stringify(result ?? null), null);
          } catch (error) {
            await finish(job.key, null, error instanceof Error ? error.message : String(error));
          }
        }
      }
      busy.current = false;
    })();
    // The functions are the same for the life of the host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
}
