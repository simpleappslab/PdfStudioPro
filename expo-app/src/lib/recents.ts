import {requireOptionalNativeModule} from 'expo';

/** Hides the pages in Android's list of open apps (`modules/recents`). Expo Go does not have this, and shows them. */
const recents = requireOptionalNativeModule<{hide: (hidden: boolean) => Promise<void>}>('Recents');
export const hideInRecents = async (hidden: boolean) => { await recents?.hide(hidden); };
