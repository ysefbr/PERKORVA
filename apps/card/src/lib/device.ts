import { browserCache, DeviceStore } from './store.js';

/** The device's card list and cache (§23.3); one instance per page load. */
const memory = new Map<string, string>();
const kv = typeof localStorage === 'undefined' ? { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) } : localStorage;
export const device = new DeviceStore(kv, browserCache());

/** Android install prompt (C-11), captured as early as possible. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}
let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    for (const l of listeners) l();
  });
}
export const installPrompt = {
  get: () => deferred,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  async use() {
    const d = deferred;
    deferred = null;
    await d?.prompt();
    for (const l of listeners) l();
  },
};

/** Device platform for the wallet buttons (§18.1: the button must match the device). */
export function walletPlatform(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent, touchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints): 'ios' | 'android' | 'other' {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return 'ios';
  return 'other';
}
