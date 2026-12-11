import dns from 'dns'

// Публичные DNS-серверы: обходят проблемы провайдерских резолверов с зеркалами.
dns.setServers(['1.1.1.1', '8.8.8.8'])

// Приоритет IPv4: в РФ подключение к серверам Mojang по IPv6 часто отваливается.
dns.setDefaultResultOrder('ipv4first')

import { app, shell, session, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { killActiveGameSync } from './game'
import { registerIpc } from './ipc'

app.setName('AxiLauncher')

// Открываем внешние ссылки только в браузере и только по https.
function openExternalSafe(url: string): void {
  try {
    if (new URL(url).protocol === 'https:') {
      void shell.openExternal(url)
    }
  } catch {
    // Некорректный URL игнорируем.
  }
}

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 940,
    minHeight: 620,
    show: false,
    frame: false,
    backgroundColor: '#FAF9F6',
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Лаунчеру не нужны камера, микрофон, геолокация и прочие разрешения.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })

  // Безопасность навигации и открытия новых окон.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      try {
        const target = new URL(url)
        const current = new URL(contents.getURL())
        if (target.origin !== current.origin) {
          event.preventDefault()
          openExternalSafe(url)
        }
      } catch {
        event.preventDefault()
      }
    })

    contents.setWindowOpenHandler((details) => {
      openExternalSafe(details.url)
      return { action: 'deny' }
    })
  })

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  // Window controls for the custom frameless title bar.
  ipcMain.on('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.on('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  registerIpc()

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  killActiveGameSync()
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
