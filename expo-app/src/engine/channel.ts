import {createStore} from '@/lib/store';

type Job = {key: number; op: string; args: string; resolve: (value: any) => void; reject: (error: Error) => void};
export type Work<T> = Promise<T> & {cancel: () => void};
export class Cancelled extends Error {}

/** The app's end of a hidden web view: jobs wait here until the web view takes them. */
export class Channel<O extends Record<string, (args: any) => any>> {
  readonly tick = createStore(0);
  private waiting: Job[] = [];
  private running = new Map<number, Job>();
  private next = 1;

  /** `later` jobs wait behind everything else, so background work never holds up a tap. */
  run<K extends keyof O & string>(op: K, args: Parameters<O[K]>[0], later = false): Work<ReturnType<O[K]>> {
    const key = this.next++;
    const work = new Promise((resolve, reject) => {
      const job = {key, op, args: JSON.stringify(args), resolve, reject};
      const last = this.waiting.findIndex(other => other.op === 'render');
      if (later || op === 'render' || last < 0) this.waiting.push(job);
      else this.waiting.splice(last, 0, job);
    }) as Work<ReturnType<O[K]>>;
    work.cancel = () => {
      const at = this.waiting.findIndex(job => job.key === key);
      if (at >= 0) this.waiting.splice(at, 1)[0].reject(new Cancelled('Cancelled'));
    };
    this.tick.set(now => now + 1);
    return work;
  }

  take = async () => {
    const job = this.waiting.shift();
    if (!job) return null;
    this.running.set(job.key, job);
    return {key: job.key, op: job.op, args: job.args};
  };

  finish = async (key: number, result: string | null, error: string | null) => {
    const job = this.running.get(key);
    this.running.delete(key);
    if (error !== null) job?.reject(Error(error));
    else job?.resolve(JSON.parse(result!));
  };

  /** The phone can close a web view to save memory. A new one picks up where it stopped. */
  restart = () => {
    this.waiting.unshift(...this.running.values());
    this.running.clear();
    this.tick.set(now => now + 1);
  };
}
