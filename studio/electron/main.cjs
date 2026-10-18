const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const SERVER_PORT = 8787;
let serverProcess = null;
let mainWindow = null;

const PROJECT_FILE_EXTENSIONS = new Set(['.ino', '.py', '.superblocks', '.json']);
const recentFilesPath = () => path.join(app.getPath('userData'), 'recent-files.json');

function readSupportedFile(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (!PROJECT_FILE_EXTENSIONS.has(extension)) return null;
  const stats = fs.statSync(filePath);
  if (!stats.isFile() || stats.size > 8 * 1024 * 1024) return null;
  return {
    name: path.basename(filePath),
    content: fs.readFileSync(filePath, 'utf8'),
    modifiedAt: stats.mtime.toISOString()
  };
}

ipcMain.handle('files:open', async () => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Studio and source files', extensions: ['superblocks', 'ino', 'py', 'json'] }
    ]
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  try {
    const file = readSupportedFile(result.filePaths[0]);
    return file ? { canceled: false, file } : { canceled: false, error: 'The selected file is too large or unsupported.' };
  } catch (error) {
    return { canceled: false, error: error instanceof Error ? error.message : 'Could not read the selected file.' };
  }
});

ipcMain.handle('files:choose-directory', async () => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  const folderPath = result.filePaths[0];
  try {
    const files = fs.readdirSync(folderPath, { withFileTypes: true })
      .filter(entry => entry.isFile() && PROJECT_FILE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
      .map(entry => readSupportedFile(path.join(folderPath, entry.name)))
      .filter(Boolean);
    return {
      canceled: false,
      folderName: path.basename(folderPath),
      files
    };
  } catch (error) {
    return { canceled: false, error: error instanceof Error ? error.message : 'Could not read that folder.' };
  }
});

ipcMain.handle('files:recent:list', () => {
  try {
    const value = JSON.parse(fs.readFileSync(recentFilesPath(), 'utf8'));
    return Array.isArray(value) ? value.slice(0, 20) : [];
  } catch {
    return [];
  }
});

ipcMain.handle('files:recent:save', (_event, entries) => {
  if (!Array.isArray(entries)) return { ok: false };
  try {
    fs.mkdirSync(path.dirname(recentFilesPath()), { recursive: true });
    fs.writeFileSync(recentFilesPath(), JSON.stringify(entries.slice(0, 20), null, 2), 'utf8');
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

// Prevent a second click on the installed shortcut from creating another
// desktop process and another local API server.
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
}

function appPath(...parts) {
  return app.isPackaged
    ? path.join(app.getAppPath(), ...parts)
    : path.join(__dirname, '..', ...parts);
}

function bundledArduinoCliPath() {
  const executable = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
  const cliPath = app.isPackaged
    ? path.join(process.resourcesPath, 'tools', executable)
    : path.join(__dirname, '..', 'tools', executable);
  return fs.existsSync(cliPath) ? cliPath : undefined;
}

function startLocalServer() {
  const serverEntry = appPath('apps', 'server', 'dist', 'index.js');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Local server build not found: ${serverEntry}`);
  }

  serverProcess = fork(serverEntry, [], {
    cwd: path.dirname(serverEntry),
    env: {
      ...process.env,
      PORT: String(SERVER_PORT),
      ARDUINO_CLI_PATH:
        bundledArduinoCliPath() ||
        process.env.ARDUINO_CLI_PATH ||
        'arduino-cli',
      ARDUINO_CONFIG_FILE: app.isPackaged
        ? path.join(process.resourcesPath, 'tools', 'arduino-cli.yaml')
        : path.join(__dirname, '..', 'arduino-cli.yaml'),
      SUPERBLOCKS_DIAGNOSTIC_LOG:
        path.join(app.getPath('userData'), 'logs', 'board-detection.log'),
      // Dependencies are bundled beside apps/server/dist, so normal ESM
      // package resolution works in the packaged app without a network.
      NODE_PATH: process.env.NODE_PATH || ''
    },
    silent: true,
    windowsHide: true
  });
  serverProcess.on('error', (error) => console.error('Local server error:', error));
}

function waitForLocalServer(timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(
        `http://127.0.0.1:${SERVER_PORT}/health`,
        response => {
          response.resume();
          resolve();
        }
      );

      request.setTimeout(900, () => request.destroy());
      request.on('error', () => {
        if (Date.now() >= deadline) {
          reject(new Error('The local Blocks Studio service did not start.'));
          return;
        }
        setTimeout(attempt, 180);
      });
    };

    attempt();
  });
}

function stopLocalServer() {
  if (serverProcess) {
    try {
      if (serverProcess.connected) serverProcess.disconnect();
      if (!serverProcess.killed) serverProcess.kill();
    } catch {
      // The child may already have exited during Windows shutdown.
    }
  }
  serverProcess = null;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#eef6f1',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const devUrl = process.env.SUPERBLOCKS_WEB_URL;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(appPath('apps', 'web', 'dist', 'index.html'));

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    dialog.showErrorBox('SuperBlocks Studio could not open', `${description} (${code})`);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    stopLocalServer();
    if (process.platform !== 'darwin') app.exit(0);
  });
}

if (hasSingleInstanceLock) {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
  try {
    startLocalServer();
    await waitForLocalServer();
    createWindow();
  } catch (error) {
    dialog.showErrorBox('SuperBlocks Studio startup failed', String(error));
    app.quit();
  }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  stopLocalServer();
  if (process.platform !== 'darwin') {
    // Force the Electron process to end after the last window closes. This is
    // important on Windows because the local server is a child process.
    app.exit(0);
  }
});
app.on('before-quit', stopLocalServer);
