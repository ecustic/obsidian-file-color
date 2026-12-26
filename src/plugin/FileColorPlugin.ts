import { debounce, MenuItem, Plugin } from 'obsidian'
import { SetColorModal } from 'plugin/SetColorModal'
import { FileColorSettingTab } from 'plugin/FileColorSettingTab'
import { getStyleRoot, StyleRoots } from 'plugin/StyleRoots'

import type { FileColorPluginSettings } from 'settings'
import { defaultSettings } from 'settings'

const rowClasses = [
  'file-color-file',
  'file-color-type-text',
  'file-color-type-background',
  'file-color-cascade',
] as const

function clearRow(row: HTMLElement) {
  row.classList.remove(...rowClasses)
  row.style.removeProperty('--file-color-color')
}

export class FileColorPlugin extends Plugin {
  settings: FileColorPluginSettings = defaultSettings
  readonly styles = new StyleRoots()
  private active = true
  private settingTab?: FileColorSettingTab
  private modals = new Set<SetColorModal>()
  private paletteListeners = new Set<() => void>()
  private paintedRows = new Set<HTMLElement>()
  private explorerStyles = new Map<Node, () => void>()
  private explorerObservers = new Map<HTMLElement | ShadowRoot, MutationObserver>()
  private refreshTimer?: ReturnType<typeof setTimeout>
  private savePending = false
  private saveSettingsInternalDebounced = debounce(() => this.saveSettingsInternal(), 3000, true)

  async onload() {
    await this.loadSettings()
    if (!this.active) return

    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        const addFileColorMenuItem = (item: MenuItem) => {
          item.setTitle('Set color')
          item.setIcon('palette')
          item.onClick(() => {
            if (!this.active) return
            const modal = new SetColorModal(this, file, (closed) => this.modals.delete(closed))
            this.modals.add(modal)
            modal.open()
          })
        }

        menu.addItem(addFileColorMenuItem)
      })
    )

    this.app.workspace.onLayoutReady(this.scheduleRefresh)
    this.registerEvent(this.app.workspace.on('layout-change', this.scheduleRefresh))
    this.registerEvent(this.app.workspace.on('window-open', this.scheduleRefresh))
    this.registerEvent(this.app.workspace.on('window-close', this.scheduleRefresh))
    this.registerEvent(this.app.vault.on('create', this.scheduleRefresh))

    this.registerEvent(
      this.app.vault.on('rename', (newFile, oldPath) => {
        for (const assignment of this.settings.fileColors) {
          if (assignment.path === oldPath || assignment.path.startsWith(oldPath + '/')) {
            assignment.path = newFile.path + assignment.path.slice(oldPath.length)
          }
        }
        this.saveSettings()
        this.scheduleRefresh()
      })
    )

    this.registerEvent(
      this.app.vault.on('delete', (file) => {
        this.settings.fileColors = this.settings.fileColors.filter(
          (assignment) => assignment.path !== file.path && !assignment.path.startsWith(file.path + '/')
        )
        this.saveSettings()
        this.scheduleRefresh()
      })
    )

    this.settingTab = new FileColorSettingTab(this.app, this)
    this.addSettingTab(this.settingTab)
  }

  onunload() {
    this.active = false
    clearTimeout(this.refreshTimer)
    for (const observer of this.explorerObservers.values()) observer.disconnect()
    this.explorerObservers.clear()
    for (const row of this.paintedRows) clearRow(row)
    this.paintedRows.clear()
    for (const release of this.explorerStyles.values()) release()
    this.explorerStyles.clear()
    for (const modal of this.modals) modal.close()
    this.modals.clear()
    this.paletteListeners.clear()
    this.settingTab?.dispose()
    this.settingTab = undefined

    if (this.savePending) this.saveSettings(true)
  }

  async loadSettings() {
    this.settings = { ...defaultSettings, palette: [], fileColors: [], ...(await this.loadData()) }
  }

  async saveSettings(immediate?: boolean) {
    if (immediate) {
      this.saveSettingsInternalDebounced.cancel()
      return this.saveSettingsInternal()
    }
    this.savePending = true
    return this.saveSettingsInternalDebounced()
  }

  private saveSettingsInternal() {
    this.savePending = false
    return this.saveData(this.settings)
  }

  getPalette = () => this.settings.palette

  subscribeToPalette = (listener: () => void) => {
    this.paletteListeners.add(listener)
    return () => {
      this.paletteListeners.delete(listener)
    }
  }

  updatePalette(palette: FileColorPluginSettings['palette']) {
    this.settings.palette = palette
    const ids = new Set(palette.map((color) => color.id))
    this.settings.fileColors = this.settings.fileColors.filter((assignment) => ids.has(assignment.color))
    this.saveSettings()
    this.applyColorStyles()
    for (const listener of this.paletteListeners) listener()
  }

  private scheduleRefresh = () => {
    if (!this.active || this.refreshTimer !== undefined) return

    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined
      this.applyColorStyles()
    }, 0)
  }

  applyColorStyles() {
    if (!this.active) return

    const { cascadeColors, colorBackground, fileColors, palette } = this.settings
    const values = new Map(palette.map((color) => [color.id, color.value]))
    const rows = new Set<HTMLElement>()
    const roots = new Set<Node>()
    const observed = new Set<HTMLElement | ShadowRoot>()

    for (const { view } of this.app.workspace.getLeavesOfType('file-explorer')) {
      const container = view.containerEl
      observed.add(container)
      if (container.shadowRoot) observed.add(container.shadowRoot)

      for (const { path, color } of fileColors) {
        const row = view.fileItems?.[path]?.el
        const value = values.get(color)
        if (!row || !value) continue

        rows.add(row)
        row.classList.add('file-color-file')
        row.classList.toggle('file-color-type-text', !colorBackground)
        row.classList.toggle('file-color-type-background', colorBackground)
        row.classList.toggle('file-color-cascade', cascadeColors)
        if (row.style.getPropertyValue('--file-color-color') !== value) {
          row.style.setProperty('--file-color-color', value)
        }

        const root = getStyleRoot(row)
        if (!root) continue
        if ('host' in root && root !== container.getRootNode()) observed.add(root)
        if (!roots.has(root) && !this.explorerStyles.has(root)) {
          const release = this.styles.attach(row)
          if (release) this.explorerStyles.set(root, release)
        }
        roots.add(root)
      }
    }

    for (const row of this.paintedRows) {
      if (!rows.has(row)) clearRow(row)
    }
    this.paintedRows = rows
    for (const [root, release] of this.explorerStyles) {
      if (roots.has(root)) continue
      release()
      this.explorerStyles.delete(root)
    }
    for (const [target, observer] of this.explorerObservers) {
      if (observed.has(target)) continue
      observer.disconnect()
      this.explorerObservers.delete(target)
    }
    for (const target of observed) {
      if (this.explorerObservers.has(target)) continue
      const Observer = target.ownerDocument.defaultView?.MutationObserver ?? MutationObserver
      const observer = new Observer(this.scheduleRefresh)
      observer.observe(target, { childList: true, subtree: true })
      this.explorerObservers.set(target, observer)
    }
  }
}
