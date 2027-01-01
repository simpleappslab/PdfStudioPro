import {useEffect, useState} from 'react';
import {View} from 'react-native';
import {Path, Svg} from 'react-native-svg';

import {ConfirmSheet} from '@/components/sheets';
import {openSheet, say, working} from '@/components/overlay';
import {FormPage, leave} from '@/components/page';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Button, Card, Field, Link, Row, Segments, Tile} from '@/components/ui';
import {accountsReady, deleteAccount, findWays, sendCode, signInWithApple, signInWithGoogle, signOut, usePerson, useWays, verifyCode} from '@/lib/account';
import {useTheme} from '@/lib/theme';

const AppleMark = ({color}: {color: string}) => (
  <Svg width={20} height={24} viewBox="0 0 20 24"><Path fill={color} d="M16.500 12.700c0-2.300 1.900-3.400 2-3.500-1.100-1.600-2.800-1.800-3.400-1.800-1.400-.2-2.800.8-3.500.8-.7 0-1.800-.8-3-.8-1.500 0-3 .9-3.800 2.300-1.600 2.800-.4 6.900 1.200 9.200.8 1.100 1.700 2.300 2.900 2.300 1.200 0 1.600-.7 3-.7s1.800.7 3 .7 2-1.100 2.800-2.200c.9-1.300 1.200-2.500 1.300-2.600-.1 0-2.500-1-2.500-3.700zM14.200 5.900c.6-.8 1.100-1.900 1-3-.9 0-2.100.6-2.700 1.400-.6.7-1.200 1.800-1 2.900 1 .1 2.100-.5 2.700-1.300z" /></Svg>
);
const GoogleMark = () => (
  <Svg width={24} height={24} viewBox="0 0 48 48">
    <Path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z" />
    <Path fill="#4285F4" d="M46.980 24.550c0-1.570-.15-3.090-.38-4.550H24v9.020h12.940c-.58 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z" />
    <Path fill="#FBBC05" d="M10.530 28.590c-.48-1.450-.76-2.990-.76-4.590s.27-3.140.76-4.590l-7.980-6.190C.92 16.460 0 20.120 0 24c0 3.880.92 7.540 2.560 10.780l7.970-6.190z" />
    <Path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z" />
  </Svg>
);

function Provider({name, mark, onPress}: {name: string; mark: React.ReactNode; onPress: () => void}) {
  const theme = useTheme();
  return (
    <Tap label={`Continue with ${name}`} onPress={onPress} style={{minHeight: 56, borderRadius: 16, borderCurve: 'continuous', flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card, boxShadow: theme.shadow, borderWidth: theme.line, borderColor: theme.hair}}>
      {mark}<Txt kind="name">{`Continue with ${name}`}</Txt>
    </Tap>
  );
}

const looksLikeEmail = (email: string) => /^\S+@\S+\.\S+$/.test(email.trim());

function SignIn() {
  const theme = useTheme();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState('');
  const address = email.trim().toLowerCase();
  const ways = useWays();
  const look = () => { if (accountsReady) findWays().catch(() => {}); };
  useEffect(look, []);

  const attempt = async (text: string, run: () => Promise<boolean>) => {
    setProblem('');
    const result = await working(text, async () => {
      try { return {ok: await run()}; } catch (error) { return {ok: false, message: (error as Error).message}; }
    });
    if (result?.message === 'NO_ACCOUNT') {
      setMode('up');
      setProblem('There is no account for this email yet. Add your name to create one.');
    } else if (result?.message) setProblem(result.message);
    return !!result?.ok;
  };
  const through = async (run: () => Promise<boolean>) => { if (await attempt('Opening the sign in page', run)) { say('You are signed in'); leave(); } };
  const send = async () => { if (await attempt('Sending your code', async () => { await sendCode(address, mode === 'up' ? {name: name.trim()} : null); return true; })) { setCode(''); setSent(true); } };
  const finish = async (value: string) => { if (await attempt('Checking the code', async () => { await verifyCode(address, value); return true; })) { say(mode === 'up' ? 'Your account is ready' : 'You are signed in'); leave(); } };
  const note = !!problem && <Txt color={theme.danger} kind="strong" accessibilityLiveRegion="assertive" role="alert" selectable>{problem}</Txt>;

  if (sent) return (
    <FormPage title="" onBack={() => setSent(false)} footer={<Button disabled={code.length < 6} onPress={() => finish(code)}>{mode === 'up' ? 'Create account' : 'Sign in'}</Button>}>
      <View style={{gap: 8}}><Txt kind="title">Check your email</Txt><Txt color={theme.muted}>{`We sent a code to ${address}. It works for one hour.`}</Txt></View>
      <Field label="Code from the email" placeholder="6-digit code" value={code} autoFocus keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={8}
        onChangeText={text => { const digits = text.replace(/\D/g, ''); setCode(digits); setProblem(''); }} />
      {note}
      <Link onPress={send} style={{alignSelf: 'flex-start'}}>Send a new code</Link>
    </FormPage>
  );
  const on = ways && ways !== 'offline' ? ways : {google: false, apple: false, email: false};
  const none = !on.google && !on.apple && !on.email;
  const waiting = accountsReady && !ways;
  const complete = looksLikeEmail(email) && (mode === 'in' || !!name.trim());
  return (
    <FormPage title="" footer={on.email && <Button disabled={!complete} onPress={send}>Email me a code</Button>}>
      <View style={{gap: 8}}>
        <Txt kind="title">{!on.email ? 'Sign in' : mode === 'in' ? 'Welcome back' : 'Create your account'}</Txt>
        <Txt color={theme.muted}>You can use the whole app without an account, and your PDFs stay on this phone. It is the same account you use on the website.</Txt>
      </View>
      {on.email && <Segments label="Sign in or create an account" options={[{id: 'in', name: 'Sign in'}, {id: 'up', name: 'Create account'}]} value={mode} onChange={next => { setMode(next); setProblem(''); }} />}
      {(on.apple || on.google) && <View style={{gap: 8}}>
        {on.apple && <Provider name="Apple" mark={<AppleMark color={theme.ink} />} onPress={() => through(signInWithApple)} />}
        {on.google && <Provider name="Google" mark={<GoogleMark />} onPress={() => through(signInWithGoogle)} />}
      </View>}
      {on.email && (on.apple || on.google) && <Txt kind="meta" style={{textAlign: 'center'}}>or use your email</Txt>}
      {on.email && mode === 'up' && <Field icon="user" label="Your name" placeholder="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />}
      {on.email && <Field icon="mail" label="Email" placeholder="you@example.com" value={email} onChangeText={text => { setEmail(text); setProblem(''); }} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => { if (complete) send(); }} />}
      {waiting && <Txt kind="meta" accessibilityLiveRegion="polite">Looking for the ways to sign in…</Txt>}
      {ways === 'offline' && <><Txt color={theme.danger} kind="strong" role="alert">You seem to be offline. Check your connection, then try again.</Txt><Link onPress={look} style={{alignSelf: 'flex-start'}}>Try again</Link></>}
      {ways && ways !== 'offline' && none && <Txt kind="meta">Signing in is turned off for now. Everything else works without an account.</Txt>}
      {note}
      {!accountsReady && !problem && <Txt kind="meta">Accounts are not connected in this version of the app yet. Everything else works without one.</Txt>}
    </FormPage>
  );
}

export function Account() {
  const person = usePerson();
  if (!person) return <SignIn />;
  const out = async () => { await working('Signing out', signOut); say('You are signed out. Your files are still here.'); };
  const remove = () => openSheet(<ConfirmSheet title="Delete your account?" text="Your sign in and any signature requests you sent are removed for good. PDFs on this phone stay." action="Delete account"
    run={async () => { if (await working('Deleting your account', async () => { await deleteAccount(); return true; })) say('Your account was deleted'); }} />);
  return (
    <FormPage title="Account">
      <View style={{alignItems: 'center', gap: 8, paddingVertical: 24}}>
        <Tile icon="user" />
        <Txt kind="headline">{person.name || 'Signed in'}</Txt>
        <Txt kind="meta" selectable>{person.email}</Txt>
      </View>
      <Card>
        <Row icon="out" title="Sign out" meta="Your files stay on this phone" onPress={out} />
        <Row icon="trash" title="Delete account" danger onPress={remove} />
      </Card>
    </FormPage>
  );
}
