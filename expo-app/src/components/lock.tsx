import {authenticateAsync} from 'expo-local-authentication';
import {useCallback, useEffect, useRef, useState} from 'react';
import {AppState, View} from 'react-native';

import {useSettings} from '@/lib/settings';

import {Backdrop} from './page';
import {Button, Notice, Tile} from './ui';

/** Covers the app until Face ID or the phone's passcode opens it. */
export function Lock() {
  const {lock} = useSettings();
  const [open, setOpen] = useState(!lock);
  const asking = useRef(false);
  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const answer = await authenticateAsync({promptMessage: 'Open your PDFs', cancelLabel: 'Not now'});
      if (answer.success) setOpen(true);
    } finally { asking.current = false; }
  }, []);
  useEffect(() => {
    if (!lock) return setOpen(true);
    const watch = AppState.addEventListener('change', state => { if (state === 'background') setOpen(false); });
    return () => watch.remove();
  }, [lock]);
  useEffect(() => { if (lock && !open) ask(); }, [lock, open, ask]);
  if (open) return null;
  return (
    <View style={{position: 'absolute', inset: 0}} accessibilityViewIsModal>
      <Backdrop>
        <View style={{flex: 1, justifyContent: 'center'}}>
          <Notice art={<Tile icon="lock" />} title="Your files are locked" actions={<Button onPress={ask}>Unlock</Button>}>Use Face ID, your fingerprint or your passcode to open them.</Notice>
        </View>
      </Backdrop>
    </View>
  );
}
