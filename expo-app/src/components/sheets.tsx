import {router} from 'expo-router';
import {useState} from 'react';
import {View} from 'react-native';

import {formatSize} from '@core/home-core.mjs';

import {pdf} from '@/engine';
import {useDriveConnected} from '@/lib/account';
import {saveToFolder, share, toDrive, pdfParcel, wordParcel, type Parcel} from '@/lib/deliver';
import {cleanName, create, edit, fileId, getDoc, newId, removeDoc, restoreOriginal, updateDoc, useDoc, useLibrary, type Doc} from '@/lib/library';
import {pickPdfs, pickPhotos} from '@/lib/pick';
import {useTheme} from '@/lib/theme';
import {tools, type ToolId} from '@/lib/tools';

import {pagesText} from './file-row';
import {Icon} from './icon';
import {closeSheet, openSheet, say, sayError, working} from './overlay';
import {PagePicture} from './page-picture';
import {Tap} from './tap';
import {Txt} from './text';
import {Button, Field, Notice, Row, Segments} from './ui';

const web = process.env.EXPO_OS === 'web';
const unlocked = (doc: Doc) => {
  if (doc.locked) say('This PDF is protected, so it can be read here but not changed.');
  return !doc.locked;
};

export function SheetTitle({children, meta}: {children: string; meta?: string}) {
  return <View style={{paddingHorizontal: 8, paddingBottom: 8}}><Txt kind="heading">{children}</Txt>{!!meta && <Txt kind="meta">{meta}</Txt>}</View>;
}

export async function openPdf() {
  closeSheet();
  try {
    const [doc] = await pickPdfs();
    if (doc) router.push(`/doc/${doc.id}`);
  } catch (error) { sayError(error); }
}

export function AddSheet() {
  return (
    <>
      <SheetTitle>Add a PDF</SheetTitle>
      <Row icon="folder" title={web ? 'From this computer' : process.env.EXPO_OS === 'ios' ? 'From Files or iCloud Drive' : 'From this phone or Drive'} onPress={openPdf} />
      <Row icon="photo" title="Photos to PDF" onPress={() => { closeSheet(); pickPhotos().catch(sayError); }} />
      <Row icon="scan" title="Scan paper" onPress={() => { closeSheet(); router.push('/scan'); }} />
    </>
  );
}

/** Where a finished file can go. */
export function SaveSheet({parcel, meta}: {parcel: Parcel; meta?: string}) {
  const drive = useDriveConnected();
  const send = (text: string, run: () => Promise<unknown>, done?: string) => async () => {
    closeSheet();
    const result = await working(text, async () => ({kept: await run()}));
    if (result && result.kept !== false && done) say(done);
  };
  const others = () => share(parcel);
  return (
    <>
      <SheetTitle meta={meta}>{`Save ${parcel.name}`}</SheetTitle>
      <Row icon="cloud" title="Google Drive" meta={drive ? 'Connected' : 'Sign in to Google the first time'} onPress={send('Saving to Google Drive', () => toDrive(parcel), 'Saved to Google Drive')} />
      {web ? <Row icon="download" title="Download" meta="Saved to your downloads" onPress={send('Preparing the file', others)} /> : (
        <>
          <Row icon="folder" title={process.env.EXPO_OS === 'ios' ? 'iCloud Drive or this iPhone' : 'A folder on this phone'} meta="You choose the folder" onPress={send('Saving the file', () => saveToFolder(parcel), 'Saved')} />
          <Row icon="cloud" title="JioCloud" meta="Pick JioAICloud in the list that opens" onPress={send('Preparing the file', others)} />
          <Row icon="share" title="Other apps" meta="Dropbox, OneDrive, WhatsApp, mail, print" onPress={send('Preparing the file', others)} />
        </>
      )}
    </>
  );
}
export const saveDoc = (doc: Doc) => openSheet(<SaveSheet parcel={pdfParcel(fileId(doc.id), doc.name)} meta={`${pagesText(doc.pages)}, ${formatSize(doc.size)}`} />);

function RenameSheet({doc}: {doc: Doc}) {
  const [name, setName] = useState(doc.name);
  const save = () => { updateDoc(doc.id, {name: cleanName(name)}); closeSheet(); };
  return (
    <View style={{gap: 16}}>
      <SheetTitle>Rename</SheetTitle>
      <Field label="Name" value={name} onChangeText={setName} autoFocus selectTextOnFocus returnKeyType="done" onSubmitEditing={save} />
      <Button disabled={!name.trim()} onPress={save}>Save name</Button>
    </View>
  );
}

/** Asks once before something that cannot be undone. */
export function ConfirmSheet({title, text, action, run}: {title: string; text: string; action: string; run: () => void}) {
  const theme = useTheme();
  return (
    <View style={{gap: 8}}>
      <SheetTitle>{title}</SheetTitle>
      <Txt color={theme.muted} style={{paddingHorizontal: 8, paddingBottom: 8}}>{text}</Txt>
      <Button kind="danger" style={{backgroundColor: theme.tint}} onPress={() => { closeSheet(); run(); }}>{action}</Button>
      <Button kind="quiet" onPress={closeSheet}>Cancel</Button>
    </View>
  );
}

const stamps = ['DRAFT', 'PAID', 'APPROVED', 'COPY', 'CONFIDENTIAL'];
const inks = [['Navy', '#22347f'], ['Red', '#c02649'], ['Green', '#1c7a4b'], ['Grey', '#5b6478']];
function StampSheet({doc}: {doc: Doc}) {
  const theme = useTheme();
  const [text, setText] = useState('DRAFT');
  const [color, setColor] = useState(inks[0][1]);
  const add = async () => {
    closeSheet();
    const done = await working('Adding the stamp', async () => { await edit(doc, out => pdf.run('stamp', {id: out, text: text.trim(), color, out})); return true; });
    if (done) { say('Stamp added to every page'); router.push(`/doc/${doc.id}`); }
  };
  return (
    <View style={{gap: 16}}>
      <SheetTitle meta="Goes across every page">Stamp or watermark</SheetTitle>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}} accessibilityRole="radiogroup" accessibilityLabel="Ready-made stamps">
        {stamps.map(name => (
          <Tap key={name} label={name} accessibilityRole="radio" accessibilityState={{checked: text === name}} aria-checked={text === name} feel onPress={() => setText(name)}
            style={{minHeight: 48, paddingHorizontal: 16, borderRadius: 24, justifyContent: 'center', backgroundColor: text === name ? theme.solid : theme.tint, borderWidth: theme.line && 1.5, borderColor: theme.hair}}>
            <Txt kind="label" color={text === name ? theme.onSolid : theme.ink}>{name}</Txt>
          </Tap>
        ))}
      </View>
      <Field label="Stamp text" placeholder="Or type your own" value={text} onChangeText={setText} maxLength={40} />
      <Swatches colors={inks} value={color} onChange={setColor} />
      <Button disabled={!text.trim()} onPress={add}>Add to every page</Button>
    </View>
  );
}

export function Swatches({colors, value, onChange}: {colors: string[][]; value: string; onChange: (color: string) => void}) {
  const theme = useTheme();
  return (
    <View style={{flexDirection: 'row'}} accessibilityRole="radiogroup" accessibilityLabel="Colour">
      {colors.map(([name, color]) => (
        <Tap key={color} label={name} accessibilityRole="radio" accessibilityState={{checked: value === color}} aria-checked={value === color} feel onPress={() => onChange(color)}
          style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
          <View style={{width: 32, height: 32, borderRadius: 16, padding: 3, borderWidth: 2, borderColor: value === color ? theme.ink : 'transparent'}}>
            <View style={{flex: 1, borderRadius: 12, backgroundColor: color}} />
          </View>
        </Tap>
      ))}
    </View>
  );
}

function NumbersSheet({doc}: {doc: Doc}) {
  const [edge, setEdge] = useState<'bottom' | 'top'>('bottom');
  const [side, setSide] = useState<'left' | 'center' | 'right'>('center');
  const add = async () => {
    closeSheet();
    const done = await working('Adding page numbers', async () => { await edit(doc, out => pdf.run('numbers', {id: out, position: `${edge}-${side}`, out})); return true; });
    if (done) { say('Page numbers added'); router.push(`/doc/${doc.id}`); }
  };
  return (
    <View style={{gap: 16}}>
      <SheetTitle meta={`Shown as 1 of ${doc.pages}`}>Page numbers</SheetTitle>
      <Segments label="Top or bottom" options={[{id: 'bottom', name: 'Bottom'}, {id: 'top', name: 'Top'}]} value={edge} onChange={setEdge} />
      <Segments label="Side" options={[{id: 'left', name: 'Left'}, {id: 'center', name: 'Middle'}, {id: 'right', name: 'Right'}]} value={side} onChange={setSide} />
      <Button onPress={add}>Add page numbers</Button>
    </View>
  );
}

function MergeSheet({first}: {first?: string}) {
  const theme = useTheme();
  const {docs} = useLibrary();
  const [picked, setPicked] = useState<string[]>(first ? [first] : []);
  const usable = docs.filter(doc => !doc.locked);
  const add = () => pickPdfs(true).then(more => setPicked(now => [...now, ...more.filter(doc => !doc.locked).map(doc => doc.id)])).catch(sayError);
  const merge = async () => {
    closeSheet();
    const files = picked.map(id => getDoc(id)!).filter(Boolean);
    const doc = await working('Joining the files', () => create(`${files[0].name} and ${files.length - 1} more`, out => pdf.run('plan', {
      sources: files.map(file => fileId(file.id)), plan: files.flatMap((file, source) => Array.from({length: file.pages}, (_, page) => ({source, page, turn: 0}))), out, copy: true,
    })));
    if (doc) router.push(`/doc/${doc.id}`);
  };
  return (
    <View style={{gap: 8}}>
      <SheetTitle meta="Tap them in the order you want">Merge PDFs</SheetTitle>
      {usable.slice(0, 12).map(doc => {
        const at = picked.indexOf(doc.id);
        return <Row key={doc.id} title={doc.name} meta={pagesText(doc.pages)} accessibilityState={{selected: at >= 0}} lead={
          <View style={{width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: at >= 0 ? theme.solid : theme.tint, borderWidth: theme.line && 1.5, borderColor: theme.hair}}>
            {at >= 0 ? <Txt kind="name" color={theme.onSolid}>{at + 1}</Txt> : <Icon name="plus" color={theme.action} />}
          </View>} end="none" onPress={() => setPicked(now => at >= 0 ? now.filter(id => id !== doc.id) : [...now, doc.id])} />;
      })}
      <Row icon="folder" title="Add from this device" onPress={add} />
      <Button disabled={picked.length < 2} onPress={merge} style={{marginTop: 8}}>{picked.length < 2 ? 'Pick at least two' : `Merge ${picked.length} PDFs`}</Button>
    </View>
  );
}

/** Runs a tool on a file. */
export function runTool(id: ToolId, doc: Doc) {
  closeSheet();
  if (id === 'read') return router.push(`/doc/${doc.id}/text`);
  if (id === 'word') return makeWord(doc);
  if (!unlocked(doc)) return;
  if (id === 'mark') router.push(`/doc/${doc.id}?tool=highlight`);
  if (id === 'sign') router.push(`/doc/${doc.id}/sign`);
  if (id === 'form') router.push(`/doc/${doc.id}/form`);
  if (id === 'arrange' || id === 'split') router.push(`/doc/${doc.id}/arrange${id === 'split' ? '?split=1' : ''}`);
  if (id === 'stamp') openSheet(<StampSheet doc={doc} />);
  if (id === 'numbers') openSheet(<NumbersSheet doc={doc} />);
  if (id === 'merge') openSheet(<MergeSheet first={doc.id} />);
  if (id === 'compress') compress(doc);
}

async function makeWord(doc: Doc) {
  const out = `cache/share/${newId()}.docx`;
  const size = await working('Making a Word file', () => pdf.run('docx', {id: fileId(doc.id), out, title: doc.name}));
  if (size) openSheet(<SaveSheet parcel={wordParcel(out, doc.name)} meta={`Word file, ${formatSize(size)}`} />);
}

async function compress(doc: Doc) {
  const small = await working('Making it smaller', () => create(`${doc.name}, small`, out => pdf.run('compress', {id: fileId(doc.id), out})));
  if (!small) return;
  if (small.size >= doc.size * 0.98) {
    await removeDoc(small.id);
    say('This PDF is already as small as it can be.');
  } else {
    say(`${formatSize(doc.size)} is now ${formatSize(small.size)}`);
    saveDoc(small);
  }
}

/** A tool opened from the Tools screen first asks which PDF. */
export function pickFor(id: ToolId) {
  if (id === 'photos') return void pickPhotos().catch(sayError);
  openSheet(id === 'merge' ? <MergeSheet /> : <PickSheet id={id} />);
}
function PickSheet({id}: {id: ToolId}) {
  const {docs} = useLibrary();
  const other = () => pickPdfs().then(([doc]) => { if (doc) runTool(id, doc); }).catch(sayError);
  return (
    <>
      <SheetTitle meta="Pick a PDF">{tools.find(tool => tool.id === id)!.name}</SheetTitle>
      {docs.slice(0, 6).map(doc => <Row key={doc.id} title={doc.name} meta={pagesText(doc.pages)} lead={<PagePicture doc={doc} width={36} height={48} />} onPress={() => runTool(id, doc)} />)}
      <Row icon="folder" title={docs.length ? 'Another PDF' : 'Choose a PDF'} onPress={other} />
    </>
  );
}

/** Everything else that can be done with a file. */
export function FileSheet({id}: {id: string}) {
  const doc = useDoc(id);
  if (!doc) return <Notice title="That file was deleted">Close this and pick another one.</Notice>;
  const remove = () => openSheet(<ConfirmSheet title={`Delete ${doc.name}?`} text="It is removed from this app. Copies you saved elsewhere stay." action="Delete" run={() => { removeDoc(id); say('Deleted'); router.navigate('/'); }} />);
  const restore = () => openSheet(<ConfirmSheet title="Go back to the original?" text="Every change made in this app to this PDF is removed." action="Go back to the original" run={async () => { if (await working('Bringing the original back', async () => { await restoreOriginal(doc); return true; })) say('This is the original again'); }} />);
  return (
    <>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 8, paddingBottom: 8}}>
        <PagePicture doc={doc} width={36} height={48} />
        <View style={{flex: 1}}><Txt kind="name" numberOfLines={2}>{doc.name}</Txt><Txt kind="meta">{`${pagesText(doc.pages)}, ${formatSize(doc.size)}`}</Txt></View>
      </View>
      <Row icon="share" title="Save or share" meta="Google Drive, iCloud, JioCloud and more" onPress={() => saveDoc(doc)} />
      <Row icon="read" title="Read text" onPress={() => runTool('read', doc)} />
      <Row icon="form" title="Fill in a form" onPress={() => runTool('form', doc)} />
      <Row icon="merge" title="Merge with another PDF" onPress={() => runTool('merge', doc)} />
      <Row icon="word" title="Convert to Word" onPress={() => runTool('word', doc)} />
      <Row icon="compress" title="Compress" onPress={() => runTool('compress', doc)} />
      <Row icon="rename" title="Rename" onPress={() => openSheet(<RenameSheet doc={doc} />)} />
      {doc.original && <Row icon="undo" title="Go back to the original" onPress={restore} />}
      <Row icon="trash" title="Delete" danger onPress={remove} />
    </>
  );
}
