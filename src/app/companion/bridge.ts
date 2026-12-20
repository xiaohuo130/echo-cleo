import { invoke, isTauri } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import type { AgendaItem, CompanionPrefs, Entry, Mode, Notice } from './agenda';

export type Snapshot = {
  day: string;
  welcome: boolean;
  items: AgendaItem[];
  prefs: CompanionPrefs;
  theme: string;
  notices: Notice[];
  error: string;
};
export type Request =
  | { type: 'sync' }
  | { type: 'done'; id: string; day: string }
  | { type: 'done-group'; group: string; day: string }
  | { type: 'add'; entry: Entry; day: string }
  | { type: 'mode'; mode: Mode }
  | { type: 'dismiss'; key: string; review?: 'snooze' | 'mute' };

export const desktop = isTauri();
export const openMain = (settings = false) => invoke('desktop_open', { settings });
export const foldMain = () => invoke('desktop_fold');
export const isBackground = () => desktop ? invoke<boolean>('desktop_background') : Promise.resolve(false);
export const sendRequest = (request: Request) => emitTo('main', 'echo:action', request);
export const sendSnapshot = (snapshot: Snapshot) => emitTo('companion', 'echo:snapshot', snapshot);
export const showNotice = (key: string) => emitTo('companion', 'echo:notice', key);
export const resetPosition = () => emitTo('companion', 'echo:reset');
export const systemNotify = (title: string, body: string, sound: boolean) =>
  invoke('desktop_notify', { title, body, sound });

/** StrictMode 首轮卸载时，listen 可能还未返回句柄。销毁后忽略已排队的消息。 */
export function onDesktop<T>(name: string, fn: (data: T) => void): () => void {
  if (!desktop) return () => {};
  let active = true;
  const registered = listen<T>('echo:' + name, ({ payload }) => { if (active) fn(payload); });
  return () => {
    active = false;
    void registered.then(unsubscribe => unsubscribe());
  };
}
