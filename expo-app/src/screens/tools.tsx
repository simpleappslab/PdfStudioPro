import {useState} from 'react';
import {View} from 'react-native';

import {Icon} from '@/components/icon';
import {TabPage} from '@/components/page';
import {pickFor} from '@/components/sheets';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Button, Card, Field, Notice, Row, Segments} from '@/components/ui';
import {useTheme} from '@/lib/theme';
import {favourites, groups, tools, type ToolId} from '@/lib/tools';

/** Other words people search for. */
const also: Partial<Record<ToolId, string>> = {read: 'ocr', redact: 'redact hide erase', password: 'encrypt protect secure'};
const short: Record<string, string> = {read: 'Read text', arrange: 'Arrange', merge: 'Merge', compress: 'Compress'};

export function Tools() {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<(typeof groups)[number]['id']>('edit');
  const words = query.trim().toLowerCase();
  const found = tools.filter(tool => words ? `${tool.name} ${tool.meta} ${also[tool.id] ?? ''}`.toLowerCase().includes(words) : tool.group === group);
  return (
    <TabPage title="Tools">
      <Field icon="search" label="Search tools" placeholder="Search tools" value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
      {words ? null : (
        <>
          <View style={{flexDirection: 'row', marginTop: 24, marginBottom: 32}}>
            {favourites.map(id => tools.find(tool => tool.id === id)!).map(({id, icon}) => (
              <Tap key={id} label={short[id]} feel onPress={() => pickFor(id)} style={{flex: 1, alignItems: 'center', gap: 8}}>
                <View style={{width: 64, height: 64, borderRadius: 24, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card, boxShadow: theme.shadow, borderWidth: theme.line, borderColor: theme.hair}}>
                  <Icon name={icon} color={theme.action} />
                </View>
                <Txt kind="label" numberOfLines={1}>{short[id]}</Txt>
              </Tap>
            ))}
          </View>
          <Segments label="Kind of tool" options={[...groups]} value={group} onChange={setGroup} />
        </>
      )}
      <View style={{marginTop: words ? 24 : 16}}>
        {found.length ? <Card>{found.map(({id, icon, name, meta}) => <Row key={id} icon={icon} title={name} meta={meta} onPress={() => pickFor(id)} />)}</Card>
          : <Notice title={`Nothing called “${query.trim()}”`} actions={<Button kind="solid" onPress={() => setQuery('')}>Show all tools</Button>}>Check the spelling, or try a shorter word.</Notice>}
      </View>
    </TabPage>
  );
}
