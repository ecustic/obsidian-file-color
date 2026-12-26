import React, { CSSProperties, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useFile } from 'hooks/useFile'
import { useModal } from 'hooks/useModal'
import { usePlugin } from 'hooks/usePlugin'

export const SetColorModalContent = () => {
  const plugin = usePlugin()
  const palette = useSyncExternalStore(plugin.subscribeToPalette, plugin.getPalette)
  const picker = useRef<HTMLDivElement>(null)
  const target = useFile()
  const modal = useModal()
  const assignment = plugin.settings.fileColors.find(
    (file) => file.path === target.path
  )?.color
  const selectedColor = palette.find((color) => color.id === assignment)?.id

  useLayoutEffect(() => {
    if (picker.current) return plugin.styles.attach(picker.current)
  }, [plugin])

  const handleSelectColor = (color: string | undefined) => {
    const { path } = target
    const fileIndex = plugin.settings.fileColors.findIndex(
      (file) => file.path === path
    )

    const file =
      fileIndex > -1 ? plugin.settings.fileColors[fileIndex] : undefined

    if (!color && file) {
      plugin.settings.fileColors.splice(fileIndex, 1)
    }

    if (color && file) {
      file.color = color
    }

    if (color && !file) {
      plugin.settings.fileColors.push({
        path,
        color,
      })
    }

    plugin.saveSettings()
    plugin.applyColorStyles()
    modal.close()
  }

  return (
    <div className="file-color-picker" ref={picker}>
      <div className="file-color-picker-cell" onClick={() => handleSelectColor(undefined)}>
        <div className={`file-color-picker-swatch${!selectedColor ? ' is-selected' : ''}`} />
        <small className="file-color-picker-name">None</small>
      </div>
      {palette.map((color) => (
        <div className="file-color-picker-cell" key={color.id} onClick={() => handleSelectColor(color.id)}>
          <div
            className={`file-color-picker-swatch${selectedColor === color.id ? ' is-selected' : ''}`}
            style={{ '--file-color-color': color.value } as CSSProperties}
          />
          <small className="file-color-picker-name">{color.name}</small>
        </div>
      ))}
    </div>
  )
}
