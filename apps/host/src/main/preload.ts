import { contextBridge, ipcRenderer } from 'electron';
import { Ipc, WindowApi } from './window-api';

// The page runs in a sandbox without Node.js. These four functions are all it can reach.
const api: WindowApi = {
  onState: (show) => void ipcRenderer.on(Ipc.State, (_event, state) => show(state)),
  ready: () => ipcRenderer.send(Ipc.Ready),
  command: (command) => ipcRenderer.invoke(Ipc.Command, command),
  shell: (action) => ipcRenderer.invoke(Ipc.Shell, action),
};
contextBridge.exposeInMainWorld('ownstream', api);
