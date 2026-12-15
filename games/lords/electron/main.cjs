// Electron shell for a desktop/Steam build. Not a dependency yet: install with
// `npm i -D electron` when packaging. Starts the bundled server on a free local port.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function start() {
  const { createServer } = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'index.js')).href);
  const srv = await createServer({ port: 0, host: '127.0.0.1', log: () => {} });
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    title: 'Puddlehold: Lords of the Puddle',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  // Steamworks overlay/achievements would hook in here via a preload bridge.
  await win.loadURL(`http://127.0.0.1:${srv.port}/`);
  app.on('before-quit', () => srv.close());
}

app.whenReady().then(start);
app.on('window-all-closed', () => app.quit());
