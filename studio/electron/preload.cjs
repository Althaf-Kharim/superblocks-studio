const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('superblocksDesktop', {
  platform: process.platform,
  version: process.versions.electron
});
