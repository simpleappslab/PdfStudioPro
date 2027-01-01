import * as SecureStore from 'expo-secure-store';

// The phone's keychain holds small values, so a session is kept in parts.
const PART = 1800;
const keyOf = (key: string) => key.replace(/[^\w.-]/g, '_');

export const sessionStorage = {
  async getItem(key: string) {
    const parts = Number(await SecureStore.getItemAsync(keyOf(key)));
    if (!parts) return null;
    const values = await Promise.all(Array.from({length: parts}, (_, i) => SecureStore.getItemAsync(`${keyOf(key)}.${i}`)));
    return values.includes(null) ? null : values.join('');
  },
  async setItem(key: string, value: string) {
    const before = Number(await SecureStore.getItemAsync(keyOf(key)));
    const parts = Math.ceil(value.length / PART);
    for (let i = 0; i < parts; i++) await SecureStore.setItemAsync(`${keyOf(key)}.${i}`, value.slice(i * PART, (i + 1) * PART));
    await SecureStore.setItemAsync(keyOf(key), String(parts));
    for (let i = parts; i < before; i++) await SecureStore.deleteItemAsync(`${keyOf(key)}.${i}`);
  },
  async removeItem(key: string) {
    const parts = Number(await SecureStore.getItemAsync(keyOf(key)));
    await SecureStore.deleteItemAsync(keyOf(key));
    for (let i = 0; i < parts; i++) await SecureStore.deleteItemAsync(`${keyOf(key)}.${i}`);
  },
};
