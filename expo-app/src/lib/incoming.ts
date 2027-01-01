import {router} from 'expo-router';
import {clearSharedPayloads, getResolvedSharedPayloadsAsync} from 'expo-sharing';
import {useEffect} from 'react';

import {sayError, working} from '@/components/overlay';

import * as disk from './disk';
import {addFromUri, newId, useLibrary, type Doc} from './library';
import {createStore} from './store';

/** What other apps asked this one to open. `null` stands for files sent through Android's share list. */
const waiting = createStore<(string | null)[]>([]);

/** Takes an address the phone opened the app with. False when it is an ordinary link into the app. */
export function takeIncoming(address: string) {
  const shared = /^[\w.]+:\/\/expo-sharing\b/.test(address);
  if (!shared && !/^(file|content):/.test(address)) return false;
  waiting.set(now => [...now, shared ? null : address]);
  return true;
}

async function addAll(addresses: (string | null)[]) {
  const uris = addresses.filter(address => address !== null);
  if (addresses.includes(null)) {
    for (const {contentUri} of await getResolvedSharedPayloadsAsync()) if (contentUri) uris.push(contentUri);
  }
  const docs: Doc[] = [];
  try {
    for (const uri of uris) {
      const {id, name} = await disk.receive(uri, `cache/incoming/${newId()}`);
      const doc = await addFromUri(await disk.uriOf(id), name);
      if (doc) docs.push(doc);
    }
  } finally {
    await disk.removeFolder('cache/incoming');
    if (addresses.includes(null)) clearSharedPayloads();
  }
  return docs;
}

/** Adds PDFs that come from other apps, and opens the PDF when there is just one. */
export function useIncoming() {
  const addresses = waiting.useValue();
  const {ready} = useLibrary();
  useEffect(() => {
    if (!ready || !addresses.length) return;
    waiting.set([]);
    working(addresses.length > 1 ? 'Adding your PDFs' : 'Adding your PDF', () => addAll(addresses)).then(docs => {
      if (docs?.length === 1) router.push(`/doc/${docs[0].id}`);
    }, sayError);
  }, [ready, addresses]);
}
