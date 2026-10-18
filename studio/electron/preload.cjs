const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('superblocksDesktop', {
  platform: process.platform,
  version: process.versions.electron,
  openFile: () => ipcRenderer.invoke('files:open'),
  chooseDirectory: () => ipcRenderer.invoke('files:choose-directory'),
  loadRecentProjects: () => ipcRenderer.invoke('files:recent:list'),
  saveRecentProjects: entries => ipcRenderer.invoke('files:recent:save', entries)
});
