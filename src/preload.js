const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getData: () => ipcRenderer.invoke('data:get'),
  setData: (key, value) => ipcRenderer.invoke('data:set', key, value),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  getPhase: () => ipcRenderer.invoke('phase:get'),
  endPhase: () => ipcRenderer.invoke('phase:end'),
  iqamahWindows: (start, days) => ipcRenderer.invoke('iqamah:windows', start, days),
  adminQr: (url) => ipcRenderer.invoke('admin:qr', url),
  adminSetPin: (pin) => ipcRenderer.invoke('admin:setPin', pin),
  adminLogoutAll: () => ipcRenderer.invoke('admin:logoutAll'),
  posterDir: () => ipcRenderer.invoke('posters:dir'),
  addPosters: () => ipcRenderer.invoke('posters:add'),
  removePoster: (file) => ipcRenderer.invoke('posters:remove', file),
  saveText: (name, content) => ipcRenderer.invoke('file:saveText', name, content),
  kasSummary: () => ipcRenderer.invoke('kas:summary'),
  pickFiles: (opts) => ipcRenderer.invoke('files:pick', opts),
  pickExe: () => ipcRenderer.invoke('files:pickExe'),
  filesExist: (paths) => ipcRenderer.invoke('files:exists', paths),
  prayerRange: (start, days, loc) => ipcRenderer.invoke('prayer:range', start, days, loc),
  methods: () => ipcRenderer.invoke('prayer:methods'),
  status: () => ipcRenderer.invoke('app:status'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  reportPlayer: (state) => ipcRenderer.send('player:state', state),
  pathForFile: (file) => webUtils.getPathForFile(file),
  on: (channel, fn) => {
    const allowed = ['player:trigger', 'player:stopAll', 'status:changed', 'update:changed', 'phase:changed', 'admin:control', 'data:changed'];
    if (allowed.includes(channel)) ipcRenderer.on(channel, (_e, ...args) => fn(...args));
  },
});
