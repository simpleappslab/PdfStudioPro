import {disableAppSwitcherProtectionAsync, enableAppSwitcherProtectionAsync} from 'expo-screen-capture';

/** Blurs the pages in the iPhone's list of open apps. */
export const hideInRecents = (hidden: boolean) => hidden ? enableAppSwitcherProtectionAsync(1) : disableAppSwitcherProtectionAsync();
