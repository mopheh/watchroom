import { useEffect, useRef, useState } from 'react'
import { usePlaybackSync } from '../usePlaybackSync.ts'

export function FilePlayer() {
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
            playsInline
            onLoadedMetadata={() => setReady(true)}
            {...events}
          />
        ) : (
          <p className="screen-note">Choose the movie file below to start watching.</p>
        )}
      </div>
      <label className="file-picker">
        Movie file (everyone picks the same one)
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
