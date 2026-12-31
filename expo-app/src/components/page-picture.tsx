import {Image} from 'expo-image';
import {useEffect, useState} from 'react';
import {PixelRatio, View} from 'react-native';

import {pdf} from '@/engine';
import * as disk from '@/lib/disk';
import {fileId, type Doc} from '@/lib/library';
import {useTheme} from '@/lib/theme';

import {Icon} from './icon';
import {Bone} from './ui';

/** Draws a page once, then reuses the picture. `base` leaves out marks, which the reader draws itself. */
export function usePicture(doc: Doc, page: number, width: number, base: boolean) {
  const pixels = Math.round(width * Math.min(PixelRatio.get(), 3));
  const id = `cache/${doc.id}/${doc.rev}-${base ? 'base' : doc.marks}-${page}-${pixels}.jpg`;
  const [state, setState] = useState<{id: string; uri?: string; failed?: boolean}>({id});
  useEffect(() => {
    let live = true, work: ReturnType<typeof pdf.run<'render'>> | undefined;
    (async () => {
      if (!await disk.exists(id)) {
        if (!live) return;
        work = pdf.run('render', {id: fileId(doc.id), page, width: pixels, out: id, base});
        await work;
      }
      const uri = await disk.uriOf(id);
      if (live) setState({id, uri});
    })().catch(() => { if (live) setState({id, failed: true}); });
    return () => { live = false; work?.cancel(); };
  }, [id, doc.id, page, pixels, base]);
  // While a new picture is drawn, the last one stays.
  return state;
}

type Look = {width: number; height: number; base?: boolean; radius?: number; turn?: number};
export function PagePicture({doc, page = 0, ...look}: Look & {doc: Doc; page?: number}) {
  return <PageImage {...usePicture(doc, page, look.width, !!look.base)} {...look} />;
}

/** `still` leaves out the fade, for a second view of a picture that is on screen already. */
export function PageImage({uri, failed, width, height, base = false, radius = 4, turn = 0, still = false}: Look & {uri?: string; failed?: boolean; still?: boolean}) {
  const theme = useTheme();
  return (
    <View style={{width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: uri ? '#ffffff' : theme.card, boxShadow: '0 2px 8px #10183a1f', alignItems: 'center', justifyContent: 'center', transform: turn ? [{rotate: `${turn}deg`}] : undefined}}>
      {uri ? <Image source={{uri}} style={{width, height}} contentFit={base ? 'fill' : 'cover'} contentPosition="top" transition={still ? 0 : 150} cachePolicy="memory" />
        : failed ? <Icon name="files" color={theme.muted} /> : <Bone width={width} height={height} radius={radius} />}
    </View>
  );
}
