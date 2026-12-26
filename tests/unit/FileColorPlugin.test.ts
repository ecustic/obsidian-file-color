import { describe, expect, it, vi } from 'vitest'
import { createPluginHarness } from './fixtures/plugin'
import { createMockFileExplorer } from './mocks/obsidian'

describe('FileColorPlugin', () => {
  it('merges saved settings with defaults', async () => {
    const { plugin } = createPluginHarness({}, { cascadeColors: true })

    await plugin.loadSettings()

    expect(plugin.settings).toEqual({
      cascadeColors: true,
      colorBackground: false,
      palette: [],
      fileColors: [],
    })
  })

  it('persists settings immediately when requested', async () => {
    const { plugin } = createPluginHarness({ cascadeColors: true })

    await plugin.saveSettings(true)

    expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings)
  })

  it('colors rows in a shadow root and a second document using one stylesheet per root', () => {
    const { app, plugin } = createPluginHarness({
      cascadeColors: true,
      colorBackground: true,
      palette: [
        { id: 'red', name: 'Red', value: '#ff0000' },
        { id: 'blue', name: 'Blue', value: '#0000ff' },
      ],
      fileColors: [
        { path: 'Folder', color: 'red' },
        { path: 'Folder/Override.md', color: 'blue' },
      ],
    })
    const shadow = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' })
    const iframe = document.body.appendChild(document.createElement('iframe'))
    const otherDocument = iframe.contentDocument!
    const shadowExplorer = createMockFileExplorer(['Folder', 'Folder/Override.md', 'Folder/Inherited.md'], shadow)
    const otherExplorer = createMockFileExplorer(['Folder'], otherDocument.body)
    app.workspace.fileExplorers.push(shadowExplorer, otherExplorer)
    const { Folder: { el: folder }, 'Folder/Override.md': { el: override }, 'Folder/Inherited.md': { el: inherited } } =
      shadowExplorer.view.fileItems
    folder.append(override, inherited)
    override.classList.add('keep-me')

    plugin.applyColorStyles()
    const style = shadow.querySelector('[data-file-color-styles]')
    expect(style).toHaveTextContent('color-mix(in srgb, var(--file-color-color) 15%, transparent)')
    expect(otherDocument.head.querySelectorAll('[data-file-color-styles]')).toHaveLength(1)
    expect(document.head.querySelector('[data-file-color-styles]')).toBeNull()
    expect(folder).toHaveClass('file-color-cascade', 'file-color-type-background')
    expect(folder.style.getPropertyValue('--file-color-color')).toBe('#ff0000')
    expect(override.style.getPropertyValue('--file-color-color')).toBe('#0000ff')
    expect(inherited.style.getPropertyValue('--file-color-color')).toBe('')

    plugin.settings.fileColors = [{ path: 'Folder', color: 'blue' }]
    plugin.settings.colorBackground = false
    plugin.settings.cascadeColors = false
    plugin.updatePalette([{ id: 'blue', name: 'Edited', value: '#abcdef' }])
    expect(shadow.querySelectorAll('[data-file-color-styles]')).toHaveLength(1)
    expect(shadow.querySelector('[data-file-color-styles]')).toBe(style)
    expect(folder).toHaveClass('file-color-type-text')
    expect(folder).not.toHaveClass('file-color-cascade')
    expect(folder).not.toHaveClass('file-color-type-background')
    expect(folder.style.getPropertyValue('--file-color-color')).toBe('#abcdef')
    expect(override.className).toBe('keep-me')
    expect(override.style.getPropertyValue('--file-color-color')).toBe('')

    plugin.onunload()
    expect(folder).not.toHaveClass('file-color-file')
    expect(folder.style.getPropertyValue('--file-color-color')).toBe('')
    expect(shadow.querySelector('[data-file-color-styles]')).toBeNull()
    expect(otherDocument.head.querySelector('[data-file-color-styles]')).toBeNull()
  })

  it('paints delayed rows and drops painted nodes when the explorer is recreated', async () => {
    const settings = {
      palette: [{ id: 'red', name: 'Red', value: '#ff0000' }],
      fileColors: [{ path: 'Folder', color: 'red' }],
    }
    const { app, plugin } = createPluginHarness(settings, settings)
    await plugin.onload()
    const fileExplorer = createMockFileExplorer([])
    app.workspace.fileExplorers.push(fileExplorer)
    plugin.applyColorStyles()

    const row = document.createElement('div')
    fileExplorer.view.fileItems.Folder = { el: row }
    fileExplorer.view.containerEl.appendChild(row)
    await vi.waitFor(() => expect(row).toHaveClass('file-color-file'))

    const replacement = createMockFileExplorer(['Folder'])
    app.workspace.fileExplorers.splice(0, 1, replacement)
    fileExplorer.view.containerEl.remove()
    await app.workspace.emit('layout-change')
    await vi.waitFor(() => expect(replacement.view.fileItems.Folder.el).toHaveClass('file-color-file'))
    expect(row).not.toHaveClass('file-color-file')
    expect(row.style.getPropertyValue('--file-color-color')).toBe('')

    const late = document.createElement('div')
    replacement.view.fileItems.Folder = { el: late }
    replacement.view.containerEl.appendChild(late)
    await app.workspace.emit('layout-change')
    plugin.onunload()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(late).not.toHaveClass('file-color-file')
    expect(replacement.view.fileItems.Folder.el.style.getPropertyValue('--file-color-color')).toBe('')
  })

  it('updates matching file color paths on rename and saves', async () => {
    const settings = {
      fileColors: [
        { path: 'Old', color: 'red' },
        { path: 'Old/Note.md', color: 'blue' },
        { path: 'Older.md', color: 'green' },
      ],
    }
    const { app, plugin } = createPluginHarness(settings, settings)

    await plugin.onload()
    await app.vault.emit('rename', { path: 'New' }, 'Old')

    expect(plugin.settings.fileColors).toEqual([
      { path: 'New', color: 'red' },
      { path: 'New/Note.md', color: 'blue' },
      { path: 'Older.md', color: 'green' },
    ])
    expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings)
  })

  it('removes deleted files and descendants from settings', async () => {
    const settings = {
      fileColors: [
        { path: 'Folder', color: 'red' },
        { path: 'Folder/Child.md', color: 'blue' },
        { path: 'Folder2.md', color: 'green' },
      ],
    }
    const { app, plugin } = createPluginHarness(settings, settings)

    await plugin.onload()
    await app.vault.emit('delete', { path: 'Folder' })

    expect(plugin.settings.fileColors).toEqual([{ path: 'Folder2.md', color: 'green' }])
    expect(plugin.saveData).toHaveBeenCalledWith(plugin.settings)
  })
})
