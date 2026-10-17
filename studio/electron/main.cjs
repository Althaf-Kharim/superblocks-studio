const { app, BrowserWindow, dialog } = require('electron');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const SERVER_PORT = 8787;
let serverProcess = null;
let mainWindow = null;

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
