import * as LocalAuthentication from 'expo-local-authentication';
import {router} from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {useEffect, useState} from 'react';
import {View} from 'react-native';

import {formatSize} from '@core/home-core.mjs';

import {openSheet, say, working} from '@/components/overlay';
import {TabPage} from '@/components/page';
import {SheetTitle} from '@/components/sheets';
import {SignaturePicture, SignatureSheet} from '@/components/signature';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Card, IconButton, Row, Segments, SwitchRow} from '@/components/ui';
import {accountsReady, connectDrive, disconnectDrive, useDriveConnected, usePerson} from '@/lib/account';
import * as disk from '@/lib/disk';
import {useLibrary} from '@/lib/library';
import {changeSettings, useSettings, type ThemeName} from '@/lib/settings';
import {themes, useTheme} from '@/lib/theme';

const SITE = 'https://pdf.briskscalar.com/';
const iphone = process.env.EXPO_OS === 'ios';
const names: Record<ThemeName, string> = {everyday: 'Everyday', dark: 'Dark', contrast: 'High contrast'};

function ThemePicker() {
  const theme = useTheme();
  const settings = useSettings();
  return (
    <View style={{flexDirection: 'row', gap: 8, padding: 8}} accessibilityRole="radiogroup" accessibilityLabel="Theme">
      {(Object.keys(themes) as ThemeName[]).map(id => {
        const look = themes[id], on = settings.theme === id;
        return (
          <Tap key={id} label={names[id]} accessibilityRole="radio" accessibilityState={{checked: on}} aria-checked={on} feel onPress={() => changeSettings({theme: id})} style={{flex: 1, alignItems: 'center', gap: 8}}>
            <View style={{alignSelf: 'stretch', padding: 3, borderRadius: 20, borderWidth: 3, borderColor: on ? theme.action : 'transparent'}}>
              <View style={{height: 96, borderRadius: 14, padding: 8, gap: 8, backgroundColor: look.background, borderWidth: 1, borderColor: '#7f8bb066'}}>
                <View style={{flex: 1, borderRadius: 8, padding: 8, alignItems: 'flex-end', justifyContent: 'flex-end', backgroundColor: look.hero[0], borderWidth: look.line && 1.5, borderColor: '#ffffff'}}><View style={{width: 24, height: 8, borderRadius: 4, backgroundColor: look.accent}} /></View>
                <View style={{flex: 1, borderRadius: 8, backgroundColor: look.card, borderWidth: look.line && 1.5, borderColor: '#ffffff'}} />
              </View>
            </View>
            <Txt kind="label" style={{textAlign: 'center'}}>{names[id]}</Txt>
          </Tap>
        );
      })}
    </View>
  );
}

function SigningSheet() {
  const {signatures, lock} = useSettings();
  const theme = useTheme();
  const setLock = async (on: boolean) => {
    if (on && !await LocalAuthentication.isEnrolledAsync()) return say('Set up Face ID, a fingerprint or a passcode in your phone settings first.');
    if (!on || (await LocalAuthentication.authenticateAsync({promptMessage: 'Lock your PDFs'})).success) changeSettings({lock: on});
  };
  return (
    <>
      <SheetTitle>Signing and lock</SheetTitle>
      {signatures.map((signature, i) => (
        <View key={signature.id} style={{flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8}}>
          <View style={{flex: 1, height: 64, borderRadius: 16, backgroundColor: '#fdfdff', alignItems: 'center', justifyContent: 'center'}}><SignaturePicture signature={signature} width={160} height={48} /></View>
          <IconButton icon="trash" label={`Delete signature ${i + 1}`} color={theme.danger} onPress={() => changeSettings({signatures: signatures.filter(other => other.id !== signature.id)})} />
        </View>
      ))}
      <Row icon="sign" title="Add a signature" meta="Kept on this phone only" onPress={() => openSheet(<SignatureSheet onDone={() => openSheet(<SigningSheet />)} />)} />
      {process.env.EXPO_OS !== 'web' && <SwitchRow title={iphone ? 'Lock with Face ID' : 'Lock with fingerprint'} meta="Ask before showing your files" on={lock} onChange={setLock} />}
    </>
  );
}

function FilesSheet() {
  const settings = useSettings();
  const {docs} = useLibrary();
  const [used, setUsed] = useState<number | null>(null);
  useEffect(() => { disk.spaceUsed().then(setUsed, () => setUsed(0)); }, [docs]);
  return (
    <View style={{gap: 8}}>
      <SheetTitle>Files and scans</SheetTitle>
      <SwitchRow title="Keep earlier versions" meta="So you can go back to them" on={settings.keepOriginal} onChange={keepOriginal => changeSettings({keepOriginal})} />
      <SwitchRow title="Make scans searchable" meta="Reads the words after each scan" on={settings.readScans} onChange={readScans => changeSettings({readScans})} />
      <View style={{padding: 8, gap: 8}}><Txt kind="name">Scan quality</Txt><Segments label="Scan quality" options={[{id: 'high', name: 'High'}, {id: 'small', name: 'Smaller files'}]} value={settings.scanQuality} onChange={scanQuality => changeSettings({scanQuality})} /></View>
      <View style={{padding: 8, gap: 8}}><Txt kind="name">Language in scans</Txt><Languages /></View>
      <View style={{flexDirection: 'row', alignItems: 'center', minHeight: 64, padding: 8}}><Txt kind="name" style={{flex: 1}}>Storage used</Txt><Txt kind="meta">{used === null ? '' : formatSize(used)}</Txt></View>
    </View>
  );
}
export function Languages({onChange}: {onChange?: () => void}) {
  const {language} = useSettings();
  return <Segments label="Language in scans" options={[{id: 'eng+hin', name: 'Both'}, {id: 'eng', name: 'English'}, {id: 'hin', name: 'हिन्दी'}]} value={language} onChange={next => { changeSettings({language: next}); onChange?.(); }} />;
}

function PlacesSheet() {
  const drive = useDriveConnected();
  const connect = async () => {
    if (drive) { await disconnectDrive(); say('Google Drive disconnected'); }
    else if (await working('Connecting Google Drive', connectDrive)) say('Google Drive connected');
  };
  return (
    <>
      <SheetTitle meta="You choose a place each time you save">Places to save</SheetTitle>
      {accountsReady && <SwitchRow title="Google Drive" meta={drive ? 'Connected for the next hour' : 'The app sees only the files it saves'} on={drive} onChange={connect} />}
      <View style={{padding: 8}}><Txt kind="name">{iphone ? 'iCloud Drive' : 'Folders on this phone'}</Txt><Txt kind="meta">Ready. Pick a folder when you save.</Txt></View>
      <View style={{padding: 8}}><Txt kind="name">JioCloud, Dropbox, OneDrive</Txt><Txt kind="meta">Ready when their app is on this phone. Pick it in the share list.</Txt></View>
    </>
  );
}

export function Settings() {
  const person = usePerson();
  const settings = useSettings();
  return (
    <TabPage title="Settings">
      {accountsReady && <Card style={{marginBottom: 16}}><Row icon="user" title={person ? person.name || person.email : 'Sign in or create an account'} meta={person ? person.name ? person.email : 'Signed in' : 'Optional, files stay on this phone'} end="next" onPress={() => router.push('/account')} /></Card>}
      <View style={{minHeight: 48, marginBottom: 8, paddingLeft: 8, justifyContent: 'center'}}><Txt kind="heading">Theme</Txt></View>
      <Card>
        <ThemePicker />
        <SwitchRow title="Match my phone" meta="Goes dark when your phone does" on={settings.matchPhone} onChange={matchPhone => changeSettings({matchPhone})} />
      </Card>
      <Card style={{marginTop: 24}}>
        <Row icon="sign" title="Signing and lock" meta={iphone ? 'Signatures, Face ID' : 'Signatures, fingerprint'} end="next" onPress={() => openSheet(<SigningSheet />)} />
        <Row icon="files" title="Files and scans" meta="Earlier versions, quality, language" end="next" onPress={() => openSheet(<FilesSheet />)} />
        <Row icon="cloud" title="Places to save" meta={[accountsReady && 'Google Drive', iphone ? 'iCloud' : 'Folders', 'JioCloud'].filter(Boolean).join(', ')} end="next" onPress={() => openSheet(<PlacesSheet />)} />
        <Row icon="help" title="Help" meta="On the website" end="out" onPress={() => WebBrowser.openBrowserAsync(SITE)} />
        <Row icon="lock" title="Privacy policy" meta="What stays on this phone" end="out" onPress={() => WebBrowser.openBrowserAsync(SITE + 'privacy.html')} />
      </Card>
    </TabPage>
  );
}
