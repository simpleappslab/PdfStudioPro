import {authenticateAsync, cancelAuthenticate, getEnrolledLevelAsync, SecurityLevel} from 'expo-local-authentication';
import {allowScreenCaptureAsync, disableAppSwitcherProtectionAsync, enableAppSwitcherProtectionAsync, preventScreenCaptureAsync} from 'expo-screen-capture';
import {useCallback, useEffect, useRef, useState} from 'react';
import {AppState, BackHandler, View} from 'react-native';

import {changeSettings, useSettings} from '@/lib/settings';

import {say} from './overlay';
import {Backdrop} from './page';
import {Button, Notice, Tile} from './ui';

const android = process.env.EXPO_OS === 'android';
let asking = false;

/** True when the phone has Face ID, a fingerprint or a passcode to ask for. */
export const canLock = async () => await getEnrolledLevelAsync() !== SecurityLevel.NONE;

/** Asks for Face ID, a fingerprint or the phone's passcode. */
export async function confirmOwner(promptMessage: string) {
  if (asking) return false;
  asking = true;
  try {
    return (await authenticateAsync({promptMessage, cancelLabel: 'Not now'})).success;
  } finally { asking = false; }
}

/** Covers the app until Face ID or the phone's passcode opens it. */
export function Lock({children}: {children: React.ReactNode}) {
  const {lock} = useSettings();
  const [open, setOpen] = useState(!lock);
  // Set when the app should ask by itself: once at start, and once each time it comes back.
  const due = useRef(lock);
  const shut = lock && !open;

  const ask = useCallback(async () => {
    // Taking the passcode off a phone needs the passcode, so this is its owner. Without this, the files would be out of reach.
    if (!await canLock()) {
      changeSettings({lock: false});
      setOpen(true);
      say('The app lock is off, because this phone has no passcode.');
    } else if (await confirmOwner('Open your PDFs')) setOpen(true);
    else if (!android && AppState.currentState === 'background') due.current = true;
  }, []);

  useEffect(() => {
    if (!lock) return setOpen(true);
    const come = (state: string | null | undefined) => {
      if (state === 'background') {
        setOpen(false);
        // Older Android phones ask for the PIN on a screen of their own, which looks like leaving the app.
        if (!asking) due.current = true;
      }
      // The phone only shows its question over an app that is in front.
      if (state === 'active' && due.current) { due.current = false; ask(); }
    };
    come(AppState.currentState);
    const watch = AppState.addEventListener('change', come);
    return () => watch.remove();
  }, [lock, ask]);

  // Hides the pages in the list of open apps. Android does this only together with blocking screenshots.
  useEffect(() => {
    if (!lock || process.env.EXPO_OS === 'web') return;
    (android ? preventScreenCaptureAsync() : enableAppSwitcherProtectionAsync(1)).catch(() => {});
    return () => { (android ? allowScreenCaptureAsync() : disableAppSwitcherProtectionAsync()).catch(() => {}); };
  }, [lock]);

  useEffect(() => {
    if (!shut) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { BackHandler.exitApp(); return true; });
    return () => back.remove();
  }, [shut]);

  // A question that Android dropped never answers, so it is called off before asking again.
  const unlock = async () => { if (android) await cancelAuthenticate(); ask(); };
  return (
    <>
      <View style={{flex: 1}} accessibilityElementsHidden={shut} importantForAccessibility={shut ? 'no-hide-descendants' : 'auto'} aria-hidden={shut}>{children}</View>
      {shut && (
        <View style={{position: 'absolute', inset: 0}} accessibilityViewIsModal>
          <Backdrop>
            <View style={{flex: 1, justifyContent: 'center'}}>
              <Notice art={<Tile icon="lock" />} title="Your files are locked" actions={<Button onPress={unlock}>Unlock</Button>}>Use Face ID, your fingerprint or your passcode to open them.</Notice>
            </View>
          </Backdrop>
        </View>
      )}
    </>
  );
}
