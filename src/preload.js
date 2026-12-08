const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rec', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  pickFolder: () => ipcRenderer.invoke('settings:pickFolder'),
  openSettings: () => ipcRenderer.invoke('settings:open'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  showFile: (file) => ipcRenderer.invoke('file:show', file),
  error: (message) => ipcRenderer.invoke('ui:error', message),
  quit: () => ipcRenderer.invoke('app:quit'),
  begin: () => ipcRenderer.invoke('rec:begin'),
  chunk: (data) => ipcRenderer.invoke('rec:chunk', data),
  finish: (info) => ipcRenderer.invoke('rec:finish', info),
  cancel: () => ipcRenderer.invoke('rec:cancel'),
  selftestDone: (result) => ipcRenderer.invoke('selftest:done', result),
  onNotice: (fn) => ipcRenderer.on('notice', (_e, text) => fn(text)),
  onProgress: (fn) => ipcRenderer.on('progress', (_e, pct) => fn(pct)),
});
