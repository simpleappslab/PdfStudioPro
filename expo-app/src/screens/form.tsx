import {router, useLocalSearchParams} from 'expo-router';
import {useEffect, useState} from 'react';
import {View} from 'react-native';

import {closeSheet, openSheet, say, working} from '@/components/overlay';
import {FormPage, leave} from '@/components/page';
import {SheetTitle} from '@/components/sheets';
import {Txt} from '@/components/text';
import {Bone, Button, Card, Field, Notice, Row, SwitchRow} from '@/components/ui';
import {pdf} from '@/engine';
import type {Field as FormField} from '@/engine/types';
import {edit, fileId, useDoc} from '@/lib/library';

export function Form() {
  const {id} = useLocalSearchParams<{id: string}>();
  const doc = useDoc(id);
  const [fields, setFields] = useState<FormField[] | null>(null);
  const [problem, setProblem] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const rev = doc?.rev;
  useEffect(() => { pdf.run('fields', {id: fileId(id)}).then(setFields, error => setProblem(error.message)); }, [id, rev]);
  const set = (name: string, value: string) => setValues(now => ({...now, [name]: value}));
  const save = async () => {
    const done = await working('Filling in the form', async () => { await edit(doc!, 'Form filled in', out => pdf.run('fill', {id: out, values, out})); return true; });
    if (done) { say('Form saved'); router.replace(`/doc/${id}`); }
  };
  if (problem || (fields && !fields.length)) return (
    <FormPage title={doc?.name ?? 'Form'}>
      <Notice title={problem ? 'This form could not be read' : 'No boxes to fill in'} actions={<><Button onPress={() => router.replace(`/doc/${id}?tool=text`)}>Type on the page</Button><Button kind="quiet" onPress={leave}>Back</Button></>}>
        {problem || 'This PDF has no form boxes. You can still type anywhere on its pages.'}
      </Notice>
    </FormPage>
  );
  return (
    <FormPage title={doc?.name ?? 'Form'} meta={fields ? `${fields.length} ${fields.length === 1 ? 'box' : 'boxes'}` : 'Looking for boxes'} footer={<Button disabled={!Object.keys(values).length} onPress={save}>Save form</Button>}>
      {!fields ? [1, 2, 3, 4].map(n => <View key={n} style={{gap: 8}}><Bone width={120} height={16} /><Bone width="100%" height={48} radius={16} /></View>)
        : fields.map(field => {
          const value = values[field.name] ?? field.value;
          if (field.kind === 'check') return <Card key={field.name}><SwitchRow title={field.label} on={!!value} onChange={on => set(field.name, on ? 'yes' : '')} /></Card>;
          if (field.kind === 'choice') return <Card key={field.name}><Row title={field.label} meta={value || 'Not chosen'} end="down" onPress={() => openSheet(<>
            <SheetTitle>{field.label}</SheetTitle>
            {field.options!.map(option => <Row key={option} title={option} end={option === value ? 'check' : 'none'} onPress={() => { set(field.name, option); closeSheet(); }} />)}
          </>)} /></Card>;
          return <View key={field.name} style={{gap: 8}}><Txt kind="label" style={{paddingLeft: 8}}>{field.label}</Txt><Field label={field.label} value={value} onChangeText={text => set(field.name, text)} tall={field.multiline} /></View>;
        })}
    </FormPage>
  );
}
