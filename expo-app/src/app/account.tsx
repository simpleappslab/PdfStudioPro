import {Redirect} from 'expo-router';

import {accountsReady} from '@/lib/account';
import {Account} from '@/screens/account';

/** A build without an account server has no sign in at all, so it never leads to a dead end. */
export default function AccountRoute() {
  return accountsReady ? <Account /> : <Redirect href="/settings" />;
}
