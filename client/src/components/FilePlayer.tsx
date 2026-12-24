import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePlaybackSync } from '../usePlaybackSync.ts'

// `children` are drawn over the picture, such as the live comments
export function FilePlayer({ children }: { children?: ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const events = usePlaybackSync(videoRef, ready)

  // Free the previous file's temporary URL
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [url])

  return (
    <>
      <div className="screen">
        {url ? (
          <video
            className="screen-fill"
            ref={videoRef}
            src={url}
            controls
            controlsList="nofullscreen"
            playsInline
            onLoadedMetadata={() => setReady(true)}
            {...events}
          />
        ) : (
          <p className="screen-note">Choose the movie file below to start watching.</p>
        )}
        {children}
      </div>
      <label className="btn btn-secondary file-picker">
        <i className="ph ph-film-strip" aria-hidden="true" />
        Choose movie file
        <span className="muted">everyone picks the same one</span>
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return
            setReady(false)
            setUrl(URL.createObjectURL(file))
          }}
        />
      </label>
    </>
  )
}
