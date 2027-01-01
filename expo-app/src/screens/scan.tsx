import {CameraView, useCameraPermissions} from 'expo-camera';
import {router} from 'expo-router';
import * as Linking from 'expo-linking';
import {StatusBar} from 'expo-status-bar';
import {useEffect, useRef, useState} from 'react';
import {AppState, View} from 'react-native';
import Animated, {FadeOut} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {Icon} from '@/components/icon';
import {sayError} from '@/components/overlay';
import {leave} from '@/components/page';
import {ScanPicture} from '@/components/scan-picture';
import {felt, Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Button, IconButton} from '@/components/ui';
import {addPhoto, pickPhotos, shots} from '@/lib/pick';

const light = '#f5f7ff';
const dim = '#14100db3';

function CameraOff({ask, canAsk}: {ask: () => void; canAsk: boolean}) {
  const photo = () => pickPhotos(true).catch(sayError);
  return (
    <View style={{flex: 1, justifyContent: 'center', padding: 24, gap: 8, width: '100%', maxWidth: 440, alignSelf: 'center'}}>
      <View style={{width: 104, height: 104, borderRadius: 40, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f5f7ff1f', marginBottom: 16}}><Icon name="scan" color={light} size={48} /></View>
      <Txt kind="headline" color={light} style={{textAlign: 'center'}}>{canAsk ? 'Scan paper with the camera' : 'The camera is turned off for this app'}</Txt>
      <Txt color="#d9d3cc" style={{textAlign: 'center', marginBottom: 16}}>{canAsk ? 'Photos of your pages are turned into a PDF on this phone. They are not uploaded.' : 'Turn on Camera in your phone settings, then come back here to scan.'}</Txt>
      <Button onPress={canAsk ? ask : () => Linking.openSettings()}>{canAsk ? 'Use the camera' : 'Open phone settings'}</Button>
      <Tap label="Use a photo instead" onPress={photo} style={{minHeight: 48, alignItems: 'center', justifyContent: 'center'}}><Txt kind="name" color={light}>Use a photo instead</Txt></Tap>
    </View>
  );
}

export function Scan() {
  const insets = useSafeAreaInsets();
  const [permission, ask, check] = useCameraPermissions();
  // Without permission, or after it was taken back, opening Scan asks again. Once it is allowed, nobody is asked.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !permission || permission.granted || !permission.canAskAgain) return;
    asked.current = true;
    ask().catch(sayError);
  }, [permission, ask]);
  // The camera may have been turned on in the phone's settings in the meantime.
  useEffect(() => {
    const back = AppState.addEventListener('change', state => { if (state === 'active') check().catch(() => {}); });
    return () => back.remove();
  }, [check]);
  const camera = useRef<CameraView>(null);
  const pages = shots.useValue();
  const [torch, setTorch] = useState(false);
  const [flash, setFlash] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);

  const shoot = async () => {
    if (busy) return;
    setBusy(true);
    felt();
    try {
      const photo = await camera.current!.takePictureAsync({quality: 0.92, shutterSound: false});
      setFlash(now => now + 1);
      setNote('Finding the edges');
      setNote(await addPhoto(photo.uri, true) ? `Page ${shots.get().length} added` : 'No edges found, so the whole photo is kept');
    } catch (error) { setNote(''); sayError(error); }
    setBusy(false);
  };
  const last = pages.at(-1);
  return (
    <View style={{flex: 1, backgroundColor: '#14110f'}}>
      <StatusBar style="light" />
      {permission?.granted && !broken ? <CameraView ref={camera} style={{position: 'absolute', inset: 0}} facing="back" enableTorch={torch} autofocus="on" onMountError={() => setBroken(true)} /> : null}
      {flash > 0 && <Animated.View key={flash} exiting={FadeOut} pointerEvents="none" style={{position: 'absolute', inset: 0, backgroundColor: '#ffffff', opacity: 0, animationName: {from: {opacity: 0.9}, to: {opacity: 0}}, animationDuration: 250}} />}
      <View style={{paddingTop: insets.top + 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
        <IconButton icon="close" label="Close scanner" color={light} onPress={leave} style={{backgroundColor: dim}} />
        {permission?.granted && !broken && <>
          <View accessibilityLiveRegion="polite" style={{flexShrink: 1, minHeight: 48, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 8, justifyContent: 'center', backgroundColor: dim}}><Txt kind="label" color={light} style={{textAlign: 'center'}}>{note || 'Fit the page in view'}</Txt></View>
          <IconButton icon="flash" label={torch ? 'Turn the light off' : 'Turn the light on'} color={torch ? '#14110f' : light} accessibilityState={{selected: torch}} onPress={() => setTorch(now => !now)} style={{backgroundColor: torch ? light : dim}} />
        </>}
      </View>
      {!permission ? null : broken ? <View style={{flex: 1, justifyContent: 'center'}}><CameraOff ask={() => setBroken(false)} canAsk /></View>
        : !permission.granted ? <CameraOff ask={ask} canAsk={permission.canAskAgain} /> : (
          <View style={{position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 24, paddingHorizontal: 24, paddingBottom: insets.bottom + 24, borderTopLeftRadius: 32, borderTopRightRadius: 32, backgroundColor: dim, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
            <View style={{width: 88}}>
              {last ? (
                <Tap label={`Check ${pages.length} scanned ${pages.length === 1 ? 'page' : 'pages'}`} onPress={() => router.push('/review')} style={{width: 56, height: 72}}>
                  <ScanPicture shot={last} width={56} height={72} side={300} />
                  <View style={{position: 'absolute', right: -8, top: -8, minWidth: 24, height: 24, borderRadius: 12, backgroundColor: light, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4}}><Txt kind="label" color="#121b4d">{pages.length}</Txt></View>
                </Tap>
              ) : <IconButton icon="photo" label="Use photos instead" color={light} onPress={() => pickPhotos(true).catch(sayError)} />}
            </View>
            <Tap label="Scan this page" disabled={busy} onPress={shoot} style={{width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: light, padding: 4}}><View style={{flex: 1, borderRadius: 32, backgroundColor: light}} /></Tap>
            <View style={{width: 88}}>{last && <Button kind="light" small disabled={busy} onPress={() => router.push('/review')}>Done</Button>}</View>
          </View>
        )}
    </View>
  );
}
