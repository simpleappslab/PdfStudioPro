import {Image} from 'expo-image';
import {useEffect, useState} from 'react';
import {View} from 'react-native';

import {pdf} from '@/engine';
import * as disk from '@/lib/disk';
import type {Shot} from '@/lib/library';

import {Bone} from './ui';

export function usePhoto(id: string | undefined) {
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    let live = true;
    if (id) disk.uriOf(id).then(now => { if (live) setUri(now); }, () => {});
    return () => { live = false; };
  }, [id]);
  return uri;
}

/** How a scanned page will look: cut out, straightened and cleaned up. */
export function ScanPicture({shot, width, height, side = 900}: {shot: Shot; width: number; height: number; side?: number}) {
  const key = `${shot.photo}-${shot.filter}-${shot.corners.map(corner => `${Math.round(corner.x)}.${Math.round(corner.y)}`).join('-')}-${side}`;
  const [made, setMade] = useState<{key: string; uri: string}>();
  useEffect(() => {
    let live = true;
    const out = `cache/photos/${key.replace(/\W+/g, '')}.jpg`;
    const work = pdf.run('flattenPhoto', {id: shot.photo, corners: shot.corners, filter: shot.filter, maxSide: side, out});
    work.then(() => disk.uriOf(out)).then(uri => { if (live) setMade({key, uri}); }, () => {});
    return () => { live = false; work.cancel(); };
    // The key covers every part of the shot that changes the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <View style={{width, height, alignItems: 'center', justifyContent: 'center'}}>
      {made ? <Image source={{uri: made.uri}} style={{width, height}} contentFit="contain" transition={150} /> : <Bone width={width * 0.8} height={height * 0.9} radius={8} />}
    </View>
  );
}
