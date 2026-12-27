import type { BrowserWindow, GlobalShortcut, IpcMainInvokeEvent } from 'electron';
import { ipcMain, globalShortcut } from 'electron';
import { readSelection, type Selection } from './selection';

const accelerator = 'CommandOrControl+Shift+Space';

/** A session belongs to the window that registered the shortcut, not to the
 * last app the user happened to visit. Only a key press can start a capture. */
export function shortcutController(
  keys: Pick<GlobalShortcut, 'register' | 'unregister'>,
  capture: () => Promise<Selection | undefined>,
) {
  let owner: BrowserWindow | undefined;
  let generation = 0;
  let pending: {id: number; ready?: boolean; selection?: Pick<Selection,'close'|'replace'>} | undefined;

  function close() {
    pending?.selection?.close();
    pending = undefined;
  }
  function disable(win: BrowserWindow) {
    if (win !== owner) return;
    keys.unregister(accelerator);
    close();
    owner = undefined;
  }
  function show(win: BrowserWindow) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  async function activate() {
    const win = owner;
    if (!win || win.isDestroyed()) return;
    if (pending) {
      if (pending.ready) show(win);
      return;
    }
    const id = ++generation;
    pending = {id};
    const selection = win.isFocused() ? undefined : await capture().catch(() => undefined);
    if (pending?.id !== id || owner !== win || win.isDestroyed()) {
      selection?.close();
      return;
    }
    pending.ready = true;
    // The renderer owns the editable draft. Keep only the one-use handle here.
    if (selection) pending.selection = {close:selection.close,replace:selection.replace};
    show(win);
    win.webContents.send('pm:quick-show', {
      id, text:selection?.text ?? '', target:selection?.target ?? '', writable:!!selection?.replace,
    });
  }
  function enable(win: BrowserWindow, on: boolean) {
    if (!on) { disable(win); return true; }
    if (owner) return win === owner;
    try {
      if (!keys.register(accelerator, () => void activate())) return false;
    } catch { return false; }
    owner = win;
    return true;
  }
  async function replace(win: BrowserWindow, id: number, text: string) {
    if (owner !== win || !win.isFocused() || pending?.id !== id || !pending.selection?.replace ||
      typeof text !== 'string' || !text.trim() || text.length > 16000 || text.includes('\0')) return false;
    const current = pending.selection;
    // A second call cannot overwrite another selection, even with a stale renderer.
    const commit = current.replace;
    if (!commit) return false;
    delete current.replace;
    try { return await commit(text); } catch { return false; }
    finally { current.close(); }
  }
  function dismiss(win: BrowserWindow, id: number) {
    if (owner === win && pending?.id === id) close();
  }
  return { enable, disable, replace, dismiss };
}

export function installQuickPolish(win: BrowserWindow) {
  const controller = shortcutController(globalShortcut, readSelection);
  const owns = (event: IpcMainInvokeEvent) =>
    !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame;
  ipcMain.handle('pm:quick-enable', (event, enabled) =>
    owns(event) && typeof enabled === 'boolean' && controller.enable(win, enabled));
  ipcMain.handle('pm:quick-replace', (event, id, text) => owns(event) && controller.replace(win, id, text));
  ipcMain.handle('pm:quick-dismiss', (event, id) => { if (owns(event)) controller.dismiss(win, id); });
  const disable = () => controller.disable(win);
  win.webContents.on('did-start-loading', disable);
  win.webContents.on('render-process-gone', disable);
  win.once('closed', () => {
    disable();
    for (const name of ['enable','replace','dismiss']) ipcMain.removeHandler('pm:quick-' + name);
  });
}
