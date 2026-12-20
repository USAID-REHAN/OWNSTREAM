import { contextBridge, ipcRenderer } from 'electron';
import { StreamBridge, StreamIpc } from './bridge';

const bridge: StreamBridge = {
  onOffer: (listener) => void ipcRenderer.on(StreamIpc.Offer, (_event, offer) => listener(offer)),
  onIce: (listener) => void ipcRenderer.on(StreamIpc.Ice, (_event, candidate) => listener(candidate)),
  onTell: (listener) => void ipcRenderer.on(StreamIpc.Tell, (_event, message) => listener(message)),
  answer: (sdp) => ipcRenderer.send(StreamIpc.Answer, sdp),
  ice: (candidate) => ipcRenderer.send(StreamIpc.OwnIce, candidate),
  input: (text) => ipcRenderer.send(StreamIpc.Input, text),
  heard: () => ipcRenderer.send(StreamIpc.Heard),
  closed: () => ipcRenderer.send(StreamIpc.Closed),
  stats: (sample) => ipcRenderer.send(StreamIpc.Stats, sample),
  captureEnded: () => ipcRenderer.send(StreamIpc.CaptureEnded),
};

contextBridge.exposeInMainWorld('stream', bridge);
