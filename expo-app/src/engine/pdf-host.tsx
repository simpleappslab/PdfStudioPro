'use dom';

import {useMemo} from 'react';

import {createOps} from './pdf-ops';
import type {HostProps} from './types';
import {useJobs} from './use-jobs';

/** An invisible web view that opens, draws and edits PDFs for the app. */
export default function PdfHost(props: HostProps) {
  const {readFile, writeFile, readAsset} = props;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ops = useMemo(() => createOps({readFile, writeFile, readAsset}), []);
  useJobs(props, ops as any);
  return null;
}
