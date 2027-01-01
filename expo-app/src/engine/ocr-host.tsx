'use dom';

import {useMemo} from 'react';

import {createOcr} from './ocr-ops';
import type {HostProps} from './types';
import {useJobs} from './use-jobs';

/** A second web view, so pages keep drawing while a scan is being read. */
export default function OcrHost(props: HostProps) {
  const {readFile, readAsset} = props;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ops = useMemo(() => createOcr({readFile, readAsset}), []);
  useJobs(props, ops as any);
  return null;
}
