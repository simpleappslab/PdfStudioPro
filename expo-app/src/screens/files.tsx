import {LinearGradient} from 'expo-linear-gradient';
import {router, useIsFocused} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import {useDeferredValue, useEffect, useState} from 'react';
import {View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {FileRow} from '@/components/file-row';
import {Icon} from '@/components/icon';
import {openSheet, working} from '@/components/overlay';
import {TabPage} from '@/components/page';
import {PagePicture} from '@/components/page-picture';
import {AddSheet} from '@/components/sheets';
import {Txt} from '@/components/text';
import {Bone, Button, Card, Field, IconButton, Link, Notice} from '@/components/ui';
import {pdf} from '@/engine';
import * as disk from '@/lib/disk';
import {create, textId, useLibrary, type Doc} from '@/lib/library';
import {useTheme} from '@/lib/theme';

function Hero({children, onSearch}: {children: React.ReactNode; onSearch?: () => void}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient colors={theme.hero} start={{x: 0.2, y: 0}} end={{x: 0.6, y: 1}} style={{paddingTop: insets.top + 16, paddingHorizontal: 24, paddingBottom: 32, borderBottomWidth: theme.line, borderColor: theme.hair}}>
      <View style={{width: '100%', maxWidth: 592, alignSelf: 'center'}}>
        <View style={{flexDirection: 'row', alignItems: 'center', minHeight: 48, marginBottom: 24}}>
          <Txt kind="title" color={theme.heroInk} style={{flex: 1}}>Files</Txt>
          <Icon name="lock" size={16} color={theme.heroMuted} />
          <Txt kind="meta" color={theme.heroMuted} style={{marginLeft: 4}}>On this device</Txt>
          {onSearch && <IconButton icon="search" label="Search files" color={theme.heroInk} onPress={onSearch} style={{marginRight: -8}} />}
        </View>
        {children}
      </View>
    </LinearGradient>
  );
}

function LastFile({doc}: {doc: Doc}) {
  const theme = useTheme();
  return (
    <View style={{flexDirection: 'row', gap: 24}}>
      <PagePicture doc={doc} page={doc.page} width={96} height={128} />
      <View style={{flex: 1}}>
        <Txt kind="heading" numberOfLines={2} color={theme.heroInk}>{doc.name}</Txt>
        <Txt kind="meta" color={theme.heroMuted}>{`Page ${doc.page + 1} of ${doc.pages}`}</Txt>
        <View style={{height: 4, borderRadius: 2, marginTop: 8, marginBottom: 16, backgroundColor: '#ffffff33', overflow: 'hidden'}}>
          <View style={{height: 4, borderRadius: 2, width: `${Math.round((doc.page + 1) / doc.pages * 100)}%`, backgroundColor: theme.accent}} />
        </View>
        <Button kind="light" small style={{marginTop: 'auto'}} onPress={() => router.push(`/doc/${doc.id}`)}>Continue</Button>
      </View>
    </View>
  );
}

function Loading() {
  return (
    <TabPage title="Files" hero={<Hero><View style={{flexDirection: 'row', gap: 24}}>
      <Bone width={96} height={128} color="#ffffff26" />
      <View style={{flex: 1}}><Bone width="70%" height={24} color="#ffffff26" /><Bone width="40%" height={16} color="#ffffff26" style={{marginTop: 8}} /><Bone width="100%" height={48} radius={16} color="#ffffff26" style={{marginTop: 'auto'}} /></View>
    </View></Hero>}>
      <View accessibilityLabel="Loading your files" style={{paddingTop: 80}}>
        <Card>{[168, 208, 136].map(width => (
          <View key={width} style={{flexDirection: 'row', gap: 16, padding: 8, minHeight: 80, alignItems: 'center'}}><Bone width={48} height={64} /><View style={{gap: 8}}><Bone width={width} height={16} /><Bone width={120} height={16} /></View></View>
        ))}</Card>
      </View>
    </TabPage>
  );
}

function Empty() {
  const sample = async () => {
    const doc = await working('Making a sample', () => create('Sample invoice', out => pdf.run('sample', {out})));
    if (doc) router.push(`/doc/${doc.id}`);
  };
  const sheet = (turn: string, x: number) => <View style={{position: 'absolute', left: 60, top: 8, width: 104, height: 136, borderRadius: 8, padding: 12, gap: 8, backgroundColor: '#fdfdff', boxShadow: '0 8px 24px #10183a26', transform: [{translateX: x}, {rotate: turn}]}}>
    <View style={{height: 8, width: 56, borderRadius: 2, backgroundColor: '#22347f'}} />
    {[80, 72, 76, 48].map(width => <View key={width} style={{height: 4, width, borderRadius: 2, backgroundColor: '#b7bfd4'}} />)}
    <View style={{height: 12, width: 72, borderRadius: 2, backgroundColor: '#8fe3fb'}} />
  </View>;
  return (
    <TabPage title="Files">
      <View style={{paddingTop: 32}}>
        <Notice title="Your PDFs will show up here" art={<View style={{width: 224, height: 160}} accessible={false}>{sheet('-10deg', -40)}{sheet('9deg', 40)}{sheet('0deg', 0)}</View>}
          actions={<><Button kind="solid" onPress={() => openSheet(<AddSheet />)}>Open a PDF</Button><Button kind="quiet" onPress={sample}>Try with a sample</Button></>}>
          Open one from your phone, or tap Scan to turn paper into a PDF. Nothing leaves this device.
        </Notice>
      </View>
    </TabPage>
  );
}

/** Finds files by name, and by the words inside the ones that have been read. */
function Search({docs, onClose}: {docs: Doc[]; onClose: () => void}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const words = useDeferredValue(query.trim().toLowerCase());
  useEffect(() => {
    Promise.all(docs.map(async doc => [doc.id, (await disk.readText(textId(doc.id)).catch(() => null) ?? '').toLowerCase()] as const)).then(list => setTexts(Object.fromEntries(list)));
  }, [docs]);
  const found = docs.filter(doc => doc.name.toLowerCase().includes(words) || (words.length > 1 && texts[doc.id]?.includes(words)));
  return (
    <>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16}}>
        <Field icon="search" label="Search files and scanned text" placeholder="Names and scanned text" value={query} onChangeText={setQuery} autoFocus autoCorrect={false} returnKeyType="search" style={{flex: 1}} />
        <Link onPress={onClose}>Cancel</Link>
      </View>
      {found.length ? <Card>{found.map(doc => <FileRow key={doc.id} doc={doc} open={open === doc.id} onToggle={() => setOpen(now => now === doc.id ? null : doc.id)} />)}</Card>
        : <Notice title={`Nothing called “${query.trim()}”`} actions={<Button kind="solid" onPress={() => openSheet(<AddSheet />)}>Open a PDF</Button>}>Check the spelling, or try a shorter word.</Notice>}
    </>
  );
}

export function Files() {
  const {ready, docs} = useLibrary();
  const theme = useTheme();
  const focused = useIsFocused();
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [searching, setSearching] = useState(false);
  if (!ready) return <Loading />;
  if (!docs.length) return <Empty />;
  if (searching) return <TabPage title="Files" titleAt={9999}><Search docs={docs} onClose={() => setSearching(false)} /></TabPage>;
  const [last, ...others] = docs;
  const shown = all ? docs : (others.length ? others : docs).slice(0, 4);
  return (
    <>
      <TabPage title="Files" titleAt={200} hero={<Hero onSearch={() => setSearching(true)}><LastFile doc={last} /></Hero>}>
        <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginTop: 24, marginBottom: 8, paddingLeft: 8}}>
          <Txt kind="heading">{all ? 'All files' : 'Recent'}</Txt>
          {docs.length > shown.length || all ? <Link onPress={() => setAll(now => !now)}>{all ? 'Show fewer' : 'Show all'}</Link> : null}
        </View>
        <Card>{shown.map(doc => <FileRow key={doc.id} doc={doc} open={open === doc.id} onToggle={() => setOpen(now => now === doc.id ? null : doc.id)} />)}</Card>
      </TabPage>
      {focused && !theme.contrast && <StatusBar style="light" />}
    </>
  );
}
