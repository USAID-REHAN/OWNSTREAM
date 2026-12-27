import { contextBridge, ipcRenderer } from 'electron';
import { LockApi, LockIpc } from './lock-api';

const api: LockApi = {
  onPage: (show) => void ipcRenderer.on(LockIpc.Page, (_event, page) => show(page)),
  ready: () => ipcRenderer.send(LockIpc.Ready),
  unlock: (password) => ipcRenderer.invoke(LockIpc.Unlock, password),
};
contextBridge.exposeInMainWorld('ownstreamLock', api);
