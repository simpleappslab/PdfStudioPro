import {createStore} from './store';

/** What a password turned out to be good for. */
export type Access = 'all' | 'read' | 'none';
export type PasswordRequest = {key: number; name: string; purpose: 'open' | 'change'; attempt: (password: string) => Promise<Access>; done: (access: Access) => void};

export const passwordRequest = createStore<PasswordRequest | null>(null);
let keys = 0;

/** Asks for a password until one works. Answers 'none' when the person gives up. */
export function askPassword(name: string, purpose: PasswordRequest['purpose'], attempt: PasswordRequest['attempt']): Promise<Access> {
  passwordRequest.get()?.done('none');
  return new Promise(resolve => {
    const done = (access: Access) => { passwordRequest.set(null); resolve(access); };
    passwordRequest.set({key: ++keys, name, purpose, attempt, done});
  });
}
