const { contextBridge, ipcRenderer } = require('electron');
const bridge = { call: async (ch, ...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (!r.ok) throw new Error(r.error); return r.data; }, onPlayerClose: (fn) => ipcRenderer.on('player:close', () => { try { fn(); } catch {} }) };
contextBridge.exposeInMainWorld('hikari', bridge);
contextBridge.exposeInMainWorld('lumen', bridge); // legacy alias — never strand the renderer again
