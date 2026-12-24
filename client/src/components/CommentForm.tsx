import { useState, type FormEvent } from 'react'
import { useStore } from '../store.ts'

const MAX_COMMENT_LENGTH = 500 // keep in step with the server

// The pill under the picture. A comment is stamped with the video's current time and
// drifts across the screen when everyone's playback reaches that moment.
export function CommentForm() {
  const sendComment = useStore((s) => s.sendComment)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (text.trim() === '' || sending) return
    setSending(true)
    // Keep the text if it failed, so it isn't lost
    if (await sendComment(text)) setText('')
    setSending(false)
  }

  return (
    <form className="comment-form" onSubmit={submit}>
      <input
        aria-label="Live comment"
        placeholder="Drop a live comment…"
        value={text}
        maxLength={MAX_COMMENT_LENGTH}
        onChange={(e) => setText(e.target.value)}
      />
      <button className="send" title="Send" aria-label="Send comment" disabled={sending || text.trim() === ''}>
        <i className="ph-bold ph-arrow-up" aria-hidden="true" />
      </button>
    </form>
  )
}
