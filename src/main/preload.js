const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Connectors IPC Interface
  listConnectors: () => ipcRenderer.invoke('connectors:list'),
  saveConnector: (connector) => ipcRenderer.invoke('connectors:save', connector),
  deleteConnector: (id) => ipcRenderer.invoke('connectors:delete', id),
  testConnector: (config) => ipcRenderer.invoke('connectors:test', config),

  // Pipelines IPC Interface
  listPipelines: () => ipcRenderer.invoke('pipelines:list'),
  savePipeline: (pipeline) => ipcRenderer.invoke('pipelines:save', pipeline),
  deletePipeline: (id) => ipcRenderer.invoke('pipelines:delete', id),
  togglePipeline: (id) => ipcRenderer.invoke('pipelines:toggle', id),
  inspectSchema: (connectorId, entity) => ipcRenderer.invoke('pipelines:inspect-schema', connectorId, entity),
  autoMatch: (localColumns, cloudPaths) => ipcRenderer.invoke('pipelines:auto-match', localColumns, cloudPaths),
  listEntities: (connectorId) => ipcRenderer.invoke('pipelines:list-entities', connectorId),

  // Telemetry & Log Streams
  getTelemetryLogs: (limit, extra) => ipcRenderer.invoke('telemetry:get-logs', limit, extra),
  getTodayStats: (startOfTodayIso) => ipcRenderer.invoke('telemetry:get-today-stats', startOfTodayIso),
  clearTelemetryLogs: () => ipcRenderer.invoke('telemetry:clear-logs'),
  onLogStream: (callback) => {
    const subscription = (event, log) => callback(log);
    ipcRenderer.on('telemetry:log-stream', subscription);
    // Return unsubscribe function
    return () => {
      ipcRenderer.removeListener('telemetry:log-stream', subscription);
    };
  },

  // Engine Status IPC Interface
  toggleEngine: (isActive) => ipcRenderer.invoke('engine:toggle', isActive),
  getEngineStatus: () => ipcRenderer.invoke('engine:status')
});
