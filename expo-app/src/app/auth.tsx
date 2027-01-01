import * as WebBrowser from 'expo-web-browser';
import {useEffect} from 'react';

import {leave} from '@/components/page';

/** Where Google and Apple send people back to. The app takes over from here. */
export default function Auth() {
  useEffect(() => { if (WebBrowser.maybeCompleteAuthSession().type !== 'success') leave(); }, []);
  return null;
}
