import stylesheet from '../../styles.css?raw'

type StyleRoot = Document | ShadowRoot

export function getStyleRoot(element: Element): StyleRoot | undefined {
  if (!element.isConnected) return
  const root = element.getRootNode()
  if (root.nodeType === 9 || (root.nodeType === 11 && 'host' in root)) {
    return root as StyleRoot
  }
}

export class StyleRoots {
  private roots = new Map<StyleRoot, { users: number; style?: HTMLStyleElement }>()

  attach(element: Element): (() => void) | undefined {
    const root = getStyleRoot(element)
    if (!root) return

    const entry = this.roots.get(root) ?? { users: 0 }
    if (entry.users === 0) {
      const document = element.ownerDocument
      const loaded = document.defaultView?.getComputedStyle(element)
        .getPropertyValue('--file-color-css-loaded').trim()
      if (loaded !== '1') {
        const style = document.createElement('style')
        style.dataset.fileColorStyles = ''
        style.textContent = stylesheet
        const target = root === document ? document.head : root
        target.appendChild(style)
        entry.style = style
      }
      this.roots.set(root, entry)
    }

    entry.users++
    return () => {
      if (--entry.users === 0) {
        entry.style?.remove()
        this.roots.delete(root)
      }
    }
  }
}
