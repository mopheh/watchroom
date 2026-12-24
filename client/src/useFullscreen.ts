import { useCallback, useEffect, useState, type RefObject } from 'react'

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>
}

const doc = document as FsDocument

// Fullscreen for our own container, not for the video inside it. The picture, the call
// tiles and the comments all live in that container, so all of them stay on screen.
// Where the browser can't fullscreen an element (iPhone Safari only does that for a
// bare video), the container is stretched over the page with CSS instead.
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [native, setNative] = useState(false)
  const [stretched, setStretched] = useState(false)

  useEffect(() => {
    const container = ref.current
    const sync = () => {
      const el = doc.fullscreenElement ?? doc.webkitFullscreenElement
      setNative(el != null && el === container)
      if (!el) unlockOrientation()
    }
    doc.addEventListener('fullscreenchange', sync)
    doc.addEventListener('webkitfullscreenchange', sync)
    return () => {
      doc.removeEventListener('fullscreenchange', sync)
      doc.removeEventListener('webkitfullscreenchange', sync)
      // Don't leave the browser fullscreen on a page that no longer has the container
      if ((doc.fullscreenElement ?? doc.webkitFullscreenElement) === container) exitNative()
    }
  }, [ref])

  // Without real fullscreen there's no Esc handling from the browser, so do it here
  useEffect(() => {
    if (!stretched) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setStretched(false)
    window.addEventListener('keydown', onKey)
    document.documentElement.classList.add('no-scroll')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.documentElement.classList.remove('no-scroll')
    }
  }, [stretched])

  const enter = useCallback(async () => {
    const el = ref.current as FsElement | null
    if (!el) return
    const request = el.requestFullscreen ?? el.webkitRequestFullscreen
    if (request) {
      try {
        await request.call(el)
        // Landscape suits a movie plus a side rail. Only some browsers allow the lock.
        try {
          await (screen.orientation as LockableOrientation).lock?.('landscape')
        } catch {
          /* not allowed here; the layout copes with portrait */
        }
        return
      } catch {
        /* refused; fall through to the CSS version */
      }
    }
    setStretched(true)
  }, [ref])

  const exit = useCallback(() => {
    setStretched(false)
    if (doc.fullscreenElement ?? doc.webkitFullscreenElement) exitNative()
  }, [])

  const full = native || stretched
  const toggle = useCallback(() => (full ? exit() : void enter()), [full, enter, exit])

  return { full, toggle }
}

function exitNative() {
  void (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc)
  unlockOrientation()
}

function unlockOrientation() {
  try {
    screen.orientation.unlock()
  } catch {
    /* nothing was locked */
  }
}
