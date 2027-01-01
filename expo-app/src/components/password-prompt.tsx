import {useState} from 'react';
import {View} from 'react-native';

import {passwordRequest, type PasswordRequest} from '@/lib/password';
import {useTheme} from '@/lib/theme';

import {Sheet} from './overlay';
import {Txt} from './text';
import {Button, Field} from './ui';

const words = {
  open: {title: 'This PDF has a password', button: 'Open PDF', wrong: 'That is not the password. Check it and try again.', note: 'Once open, it stays open in this app. A copy you save or share has no password unless you add one again.'},
  change: {title: 'Changes need a password', button: 'Allow changes', wrong: 'That is not the password for changes. Check it and try again.', note: 'The person who made this PDF set a password for changing it. You can read it without one.'},
};

function Ask({request: {name, purpose, attempt, done}}: {request: PasswordRequest}) {
  const theme = useTheme();
  const say = words[purpose];
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!password || busy) return;
    setBusy(true);
    try {
      const access = await attempt(password);
      if (access === 'all' || (access === 'read' && purpose === 'open')) return done(access);
      setProblem(access === 'read' ? 'That password opens the PDF but does not allow changes.' : say.wrong);
    } catch (error) { setProblem((error as Error).message); }
    setBusy(false);
  };
  return (
    <View style={{gap: 16}}>
      <View style={{paddingHorizontal: 8}}><Txt kind="heading">{say.title}</Txt><Txt kind="meta" numberOfLines={2}>{name}</Txt></View>
      <Field label="Password" placeholder="Password" secret autoFocus value={password} onChangeText={text => { setPassword(text); setProblem(''); }} returnKeyType="go" onSubmitEditing={send} />
      <Txt kind="meta" color={problem ? theme.danger : undefined} style={{paddingHorizontal: 8}} accessibilityLiveRegion="polite">{problem || say.note}</Txt>
      <Button disabled={!password || busy} onPress={send}>{busy ? 'Checking' : say.button}</Button>
      <Button kind="quiet" onPress={() => done('none')}>Cancel</Button>
    </View>
  );
}

/** Sits above every other sheet, so a file can ask for its password in the middle of something else. */
export function PasswordPrompt() {
  const request = passwordRequest.useValue();
  return request && <Sheet key={request.key} content={<Ask request={request} />} onClose={() => request.done('none')} />;
}
