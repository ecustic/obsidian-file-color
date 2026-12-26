import React from 'react'
import { FileColorPlugin } from 'plugin/FileColorPlugin'
import { App, PluginSettingTab } from 'obsidian'
import { createRoot, Root } from 'react-dom/client'
import { PluginContext } from 'hooks/usePlugin'
import { SettingsPanel } from 'modules/SettingsPanel'

export class FileColorSettingTab extends PluginSettingTab {
  plugin: FileColorPlugin
  private root?: Root
  private releaseStyles?: () => void
  private visible = false

  constructor(app: App, plugin: FileColorPlugin) {
    super(app, plugin)
    this.plugin = plugin
  }

  display(): void {
    this.visible = true
    this.root ??= createRoot(this.containerEl)
    this.root.render(
      <React.StrictMode>
        <PluginContext.Provider value={this.plugin}>
          <SettingsPanel panelRef={(element) => {
            this.releaseStyles?.()
            this.releaseStyles = element && this.visible
              ? this.plugin.styles.attach(element)
              : undefined
          }} />
        </PluginContext.Provider>
      </React.StrictMode>
    )
  }

  hide(): void {
    this.visible = false
    this.releaseStyles?.()
    this.releaseStyles = undefined
  }

  dispose(): void {
    this.hide()
    this.root?.unmount()
    this.root = undefined
  }
}
