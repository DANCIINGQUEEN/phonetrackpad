// auth-preload.js — Preload script for auth password dialog window
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAuth', {
  submitPassword: (password) => ipcRenderer.send('auth-submit', password),
});
