// trust-preload.js — Preload script for trust approval popup window
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronTrust', {
  respond: (decision) => ipcRenderer.send('trust-response', decision),
});
