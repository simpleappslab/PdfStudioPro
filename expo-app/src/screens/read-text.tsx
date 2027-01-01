import * as Clipboard from 'expo-clipboard';
import {useLocalSearchParams} from 'expo-router';
import {useEffect, useState} from 'react';
import {View} from 'react-native';

import {openSheet, say, sayError} from '@/components/overlay';
import {FormPage, leave} from '@/components/page';
import {SaveSheet} from '@/components/sheets';
import {Txt} from '@/components/text';
import {Bone, Button, Card, IconButton, Notice, Tile} from '@/components/ui';
import {textParcel} from '@/lib/deliver';
import * as disk from '@/lib/disk';
import {newId, useDoc} from '@/lib/library';
import {readPages, textOf, useReading, type SavedText} from '@/lib/reading';
import {useTheme} from '@/lib/theme';

import {Languages} from './settings';

export function ReadText() {
  const {id} = useLocalSearchParams<{id: string}>();
  const theme = useTheme();
  const doc = useDoc(id);
  const reading = useReading(id);
  const [text, setText] = useState<SavedText | null | undefined>();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    // Runs again when reading in the background ends.
    if (doc && !reading) textOf(doc).then(setText, error => setProblem(error.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.rev, !reading]);
  if (!doc) return <FormPage title="Not found"><Notice title="That file is not here" actions={<Button onPress={leave}>Back to files</Button>}>It may have been deleted.</Notice></FormPage>;

  const read = () => { setProblem(''); readPages(id).then(setText, error => setProblem(error.message)); };
  const whole = text?.pages.map(page => page.trim()).filter(Boolean).join('\n\n') ?? '';
  const copy = async () => { await Clipboard.setStringAsync(whole); say('Text copied'); };
  const share = async () => {
    try {
      const file = `cache/share/${newId()}.txt`;
      await disk.writeText(file, whole);
      openSheet(<SaveSheet parcel={textParcel(file, doc.name)} meta="Plain text" />);
    } catch (error) { sayError(error); }
  };

  if (reading) return (
    <FormPage title={doc.name} meta="Reading on this phone">
      <View style={{gap: 8, paddingVertical: 8}} accessibilityLiveRegion="polite">
        <Txt kind="headline">{`Reading page ${Math.min(reading.done + 1, reading.total)} of ${reading.total}`}</Txt>
        <View style={{height: 8, borderRadius: 4, backgroundColor: theme.segment, overflow: 'hidden', borderWidth: theme.line && 1, borderColor: theme.hair}}><View style={{height: 8, borderRadius: 4, backgroundColor: theme.action, width: `${Math.max(4, reading.done / reading.total * 100)}%`}} /></View>
        <Txt color={theme.muted}>You can leave this screen. It carries on while the app is open.</Txt>
      </View>
      <Card style={{padding: 24, gap: 12}}>{(['92%', '100%', '84%', '96%', '60%'] as const).map(width => <Bone key={width} width={width} height={16} />)}</Card>
    </FormPage>
  );
  if (problem) return <FormPage title={doc.name}><Notice art={<Tile icon="read" />} title="The text could not be read" actions={<><Button onPress={read}>Try again</Button><Button kind="quiet" onPress={leave}>Back</Button></>}>{problem}</Notice></FormPage>;
  if (text === undefined) return <FormPage title={doc.name} meta="Looking for text"><Card style={{padding: 24, gap: 12}}>{(['92%', '100%', '84%'] as const).map(width => <Bone key={width} width={width} height={16} />)}</Card></FormPage>;
  if (!whole) return (
    <FormPage title={doc.name} meta="Pages are pictures" footer={<Button onPress={read}>{text ? 'Read again' : 'Read the text'}</Button>}>
      <Notice art={<Tile icon="read" />} title={text ? 'No words were found' : 'Turn this scan into text'}>
        {text ? 'Try the other language, or scan the page again in better light.' : 'The words are read on this phone, even without internet. Afterwards you can copy them, search them and highlight them.'}
      </Notice>
      <Txt kind="label" style={{paddingLeft: 8}}>Language on the page</Txt>
      <Languages />
    </FormPage>
  );
  return (
    <FormPage title={doc.name} meta={`${whole.split(/\s+/).length} words`} footer={<View style={{flexDirection: 'row', gap: 8}}><Button style={{flex: 1}} icon="copy" onPress={copy}>Copy all</Button><IconButton icon="share" label="Save or share the text" onPress={share} style={{width: 56, height: 56, borderRadius: 16, backgroundColor: theme.card, borderWidth: theme.line, borderColor: theme.hair}} /></View>}>
      {text!.pages.map((page, i) => page.trim() ? (
        <View key={i} style={{gap: 8}}>
          {text!.pages.length > 1 && <Txt kind="label" color={theme.muted} style={{paddingLeft: 8}}>{`Page ${i + 1}`}</Txt>}
          <Card style={{padding: 16}}><Txt selectable>{page.trim()}</Txt></Card>
        </View>
      ) : null)}
      {text!.language && <View style={{gap: 8, paddingTop: 8}}><Txt kind="label" style={{paddingLeft: 8}}>Words look wrong? Pick the language and read again</Txt><Languages /><Button kind="quiet" onPress={read}>Read again</Button></View>}
    </FormPage>
  );
}
