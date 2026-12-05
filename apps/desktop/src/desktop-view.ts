/** Native child views on Electron releases with and without WebContentsView. */

import { BrowserView, WebContentsView, type View, type WebContents, type WebPreferences } from 'electron'

/** Bounds relative to the owning window's content area. */
export interface DesktopViewBounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Window APIs a child view needs; each supported Electron release supplies one of the two pairs. */
export interface DesktopViewOwner {
  readonly contentView?: Pick<View, 'addChildView' | 'removeChildView'>
  readonly addBrowserView?: (view: BrowserView) => void
  readonly removeBrowserView?: (view: BrowserView) => void
}

/** Methods shared by both native view classes, named here to avoid their deprecated declarations. */
interface ViewMethods {
  readonly webContents: WebContents
  /** @param bounds - New rectangle in content coordinates. */
  setBounds(bounds: DesktopViewBounds): void
  /** @param color - Native view background, including an alpha channel. */
  setBackgroundColor(color: string): void
}

/** A child view the shell can mount, resize, hide and release on either Electron release. */
export interface DesktopView {
  readonly webContents: WebContents
  /** @param bounds - New rectangle in content coordinates. */
  setBounds(bounds: DesktopViewBounds): void
  /** @param color - Native view background, including an alpha channel. */
  setBackgroundColor(color: string): void
  /** @param visible - Whether the owned document may paint. */
  setVisible(visible: boolean): void
  /** @param owner - Window that hosts the view for its lifetime. */
  attach(owner: DesktopViewOwner): void
  /** @param owner - Window the view was attached to. */
  detach(owner: DesktopViewOwner): void
}

/**
 * Create a child view backed by `WebContentsView` on Electron 30+ and `BrowserView` on Electron 22.
 * @param webPreferences - Sandboxed, isolated preferences for the owned document.
 * @returns A release-independent child view whose owner attaches it with the matching API.
 */
export function createDesktopView(webPreferences: WebPreferences): DesktopView {
  let bounds: DesktopViewBounds = { x: 0, y: 0, width: 0, height: 0 }
  let visible = true
  if (typeof WebContentsView === 'function') {
    const view = new WebContentsView({ webPreferences })
    const methods: ViewMethods = view
    const applyBounds = (): void => { methods.setBounds(visible ? bounds : { ...bounds, width: 0, height: 0 }) }
    return {
      webContents: methods.webContents,
      setBounds(next) { bounds = next; applyBounds() },
      setBackgroundColor(color) { methods.setBackgroundColor(color) },
      setVisible(next) { visible = next; view.setVisible(next) },
      attach(owner) {
        if (owner.contentView === undefined) throw new Error('desktop view: WebContentsView requires a content view')
        owner.contentView.addChildView(view)
      },
      detach(owner) { owner.contentView?.removeChildView(view) },
    }
  }
  const view = new BrowserView({ webPreferences })
  const methods: ViewMethods = view
  // BrowserView has no visibility flag; collapse its rectangle while hidden so the
  // document stays attached without painting over its owner.
  const applyBounds = (): void => { methods.setBounds(visible ? bounds : { ...bounds, width: 0, height: 0 }) }
  return {
    webContents: methods.webContents,
    setBounds(next) { bounds = next; applyBounds() },
    setBackgroundColor(color) { methods.setBackgroundColor(color) },
    setVisible(next) { visible = next; applyBounds() },
    attach(owner) {
      if (owner.addBrowserView === undefined) throw new Error('desktop view: BrowserView requires addBrowserView')
      owner.addBrowserView(view)
    },
    detach(owner) { owner.removeBrowserView?.(view) },
  }
}
