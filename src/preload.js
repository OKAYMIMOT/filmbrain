const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = c => (...a) => ipcRenderer.invoke(c, ...a);
contextBridge.exposeInMainWorld('fb', { pathFor: f => webUtils.getPathForFile(f),
  ...Object.fromEntries(['setProject','ratecard','budget','compliance','shotlist','revdiff','schedule','callsheet','previewNotes','applyNotes','risks','setKey','ingest','docs','clearDocs','reclassify','reject','approve','scenes','updateScene','breakdown','element','addElement','getDict','setDict','history','exportCsv','exportScheduleXlsx','exportScheduleHtml','exportSchedulePdf','stage','googleStatus','googleConnect','googleDisconnect','googleWriteSchedule'].map(c => [c, call(c)])) });
