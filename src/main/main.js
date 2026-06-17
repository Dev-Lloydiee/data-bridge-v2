import { app, BrowserWindow, session } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase } from './database/dbManager.js';
import { initCryptography } from './security/cryptoManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Load the static placeholder index.html
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  // Prevent renderer from navigating to external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
  });

  // Prevent renderer from spawning new windows
  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Set up Content Security Policy (CSP) header filter
app.whenReady().then(async () => {
  // Initialize Cryptography Engine
  try {
    await initCryptography();
  } catch (error) {
    console.error('[Main] Failed to initialize cryptography manager:', error);
  }

  // Initialize the SQLite State Engine
  try {
    initDatabase();
  } catch (error) {
    console.error('[Main] Failed to initialize state engine database:', error);
  }

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"
        ]
      }
    });
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
