const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = c => (...a) => ipcRenderer.invoke(c, ...a);
contextBridge.exposeInMainWorld('fb', { pathFor: f => webUtils.getPathForFile(f),
  onLlmDownloadProgress: fn => ipcRenderer.on('llmDownloadProgress', (_e, p) => fn(p)),
  ...Object.fromEntries(['setProject','ratecard','budget','compliance','shotlist','revdiff','schedule','callsheet','previewNotes','applyNotes','risks','setKey','setGeminiKey','geminiKeyStatus','setGoogleMapsKey','googleMapsKeyStatus','getShotOrder','setShotOrder','ingest','docs','clearDocs','reclassify','reject','approve','scenes','updateScene','updateScenesBatch','breakdown','element','addElement','getDict','setDict','history','exportCsv','exportScheduleXlsx','exportScheduleHtml','exportSchedulePdf','stage','googleStatus','googleConnect','googleDisconnect','googleWriteSchedule','llmStatus','llmDownload','llmEditSchedule','getBoardPanels','assignBoardPanel'].map(c => [c, call(c)])) });
