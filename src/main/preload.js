import { contextBridge } from 'electron';

// Expose an empty bridge pattern for Task 1.1
contextBridge.exposeInMainWorld('electronAPI', {
  // APIs will be added here in subsequent phases
});
