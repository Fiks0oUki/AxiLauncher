import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { OpenDialogOptions } from 'electron'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type {
  ApplyContentUpdateRequest,
  ContentToggleRequest,
  ContentUpdateRequest,
  CreateBuildInput,
  DeleteContentRequest,
  DownloadRequest,
  ElyLoginRequest,
  ImportBuildRequest,
  ModpackInstallRequest,
  ModrinthSearchParams,
  ModLoader,
  Locale,
  VersionFileQuery
} from '../shared/types'
import { translate } from '../shared/i18n'
import {
  applyContentUpdate,
  checkContentUpdate,
  deleteContent,
  getProjects,
  listContent,
  toggleContent
} from './content'
import { getElyAccountInfo, loginEly, logoutEly, restoreElySession } from './ely'
import { createBuild, deleteBuild, getInstalled } from './files'
import { importBuild, inspectImport, isNameTaken } from './import'
import { registerGameIpc } from './game'
import { getLoaderVersions, getMinecraftVersions } from './meta'
import { installContent, installModpack, resolveVersionFile, searchProjects } from './modrinth'
import { registerRepairIpc } from './repair'
import { findBuild, getLocale, loadStore, saveStore, setLocale } from './store'

export function registerIpc(): void {
  ipcMain.handle('app:copy-text', (_event, text: string) => {
    clipboard.writeText(String(text).slice(0, 20000))
    return { ok: true }
  })

  ipcMain.handle('launcher:get-state', () => {
    const store = loadStore()
    return { gameDir: store.gameDir, builds: store.builds, locale: store.locale }
  })

  ipcMain.handle('launcher:set-locale', (_event, locale: Locale) => {
    setLocale(locale)
    return { ok: true }
  })

  ipcMain.handle('launcher:choose-game-dir', async () => {
    const store = loadStore()
    const options: OpenDialogOptions = {
      title: translate(getLocale() ?? 'ru', 'dialog.chooseGameDir'),
      defaultPath: store.gameDir,
      properties: ['openDirectory', 'createDirectory']
    }
    const window = BrowserWindow.getFocusedWindow()
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)

    if (result.canceled || !result.filePaths[0]) return null

    store.gameDir = result.filePaths[0]
    mkdirSync(store.gameDir, { recursive: true })
    saveStore()
    return store.gameDir
  })

  ipcMain.handle('launcher:create-build', (_event, input: CreateBuildInput) => createBuild(input))

  ipcMain.handle('launcher:choose-import-file', async () => {
    const options: OpenDialogOptions = {
      title: translate(getLocale() ?? 'ru', 'dialog.chooseImport'),
      properties: ['openFile'],
      filters: [
        {
          name: translate(getLocale() ?? 'ru', 'dialog.importFilter'),
          extensions: ['mrpack', 'zip']
        }
      ]
    }
    const window = BrowserWindow.getFocusedWindow()
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)

    if (result.canceled || !result.filePaths[0]) return null
    return result.filePaths[0]
  })

  ipcMain.handle('launcher:inspect-import', (_event, archivePath: string) =>
    inspectImport(archivePath)
  )

  ipcMain.handle('launcher:build-name-taken', (_event, name: string) => isNameTaken(name))

  ipcMain.handle('launcher:import-build', async (event, request: ImportBuildRequest) => {
    const result = await importBuild(request, (progress) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('launcher:import-progress', progress)
      }
    })

    if (result.ok && !event.sender.isDestroyed()) {
      // Заставляем открытое окно «Управление сборкой» перечитать файлы с диска.
      event.sender.send('content:changed')
    }

    return result
  })

  ipcMain.handle('launcher:delete-build', (_event, id: string) => {
    deleteBuild(id)
    return { ok: true }
  })

  ipcMain.handle('launcher:open-instance', async (_event, id: string) => {
    const build = findBuild(id)
    if (!build) throw new Error(translate(getLocale() ?? 'ru', 'dialog.chooseGameDirError'))
    if (!existsSync(build.dir)) {
      mkdirSync(join(build.dir, 'mods'), { recursive: true })
    }
    const error = await shell.openPath(build.dir)
    if (error) throw new Error(error)
    return { ok: true }
  })

  ipcMain.handle('launcher:open-game-dir', async () => {
    const store = loadStore()
    mkdirSync(store.gameDir, { recursive: true })
    const error = await shell.openPath(store.gameDir)
    if (error) throw new Error(error)
    return { ok: true }
  })

  ipcMain.handle('launcher:get-installed', (_event, buildId: string) => getInstalled(buildId))

  ipcMain.handle('ely:get-account', () => getElyAccountInfo())

  ipcMain.handle('ely:restore', () => restoreElySession())

  ipcMain.handle('ely:login', (_event, request: ElyLoginRequest) => loginEly(request))

  ipcMain.handle('ely:logout', () => logoutEly())

  ipcMain.handle('meta:minecraft-versions', () => getMinecraftVersions())

  ipcMain.handle('meta:loader-versions', (_event, loader: ModLoader, gameVersion: string) =>
    getLoaderVersions(loader, gameVersion)
  )

  ipcMain.handle('catalog:search', (_event, params: ModrinthSearchParams) => searchProjects(params))

  ipcMain.handle('catalog:resolve-file', (_event, query: VersionFileQuery) =>
    resolveVersionFile(query)
  )

  ipcMain.handle('catalog:download', (_event, request: DownloadRequest) => installContent(request))

  ipcMain.handle('catalog:install-modpack', (_event, request: ModpackInstallRequest) =>
    installModpack(request)
  )

  ipcMain.handle('catalog:projects', (_event, ids: string[]) => getProjects(ids))

  ipcMain.handle('content:list', (_event, buildId: string) => listContent(buildId))

  ipcMain.handle('content:toggle', (_event, request: ContentToggleRequest) =>
    toggleContent(request)
  )

  ipcMain.handle('content:delete', (_event, request: DeleteContentRequest) =>
    deleteContent(request)
  )

  ipcMain.handle('content:check-update', (_event, request: ContentUpdateRequest) =>
    checkContentUpdate(request)
  )

  ipcMain.handle('content:apply-update', (_event, request: ApplyContentUpdateRequest) =>
    applyContentUpdate(request)
  )

  registerGameIpc()
  registerRepairIpc()
}
