const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lumen', { call: async (ch, ...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (!r.ok) throw new Error(r.error); return r.data; } });
