import { createServer } from 'node:http'
import express from 'express'
import { createGuestToken, requireAuth } from './auth.js'
import { createRoom, getRoom } from './rooms.js'
import { attachSockets } from './socket.js'
import { MOVIE_SOURCES, type MovieSource } from './types.js'

const MAX_NAME_LENGTH = 40
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

const app = express()
app.use(express.json())

const isMovieSource = (value: unknown): value is MovieSource =>
    MOVIE_SOURCES.includes(value as MovieSource)

app.get('/health', (req, res) => {
    res.json({ ok: true })
})

app.post('/login', (req, res) => {
    const { name } = req.body ?? {}
    const trimmed = typeof name === 'string' ? name.trim() : ''

    if (trimmed === '' || trimmed.length > MAX_NAME_LENGTH) {
        res.status(400).json({ error: `name must be 1 to ${MAX_NAME_LENGTH} characters` })
        return
    }

    res.json({ token: createGuestToken(trimmed) })
})

app.post('/rooms', requireAuth, async (req, res) => {
    // req.body is undefined when the request has no JSON body
    const { source, id } = req.body ?? {}

    if (!isMovieSource(source)) {
        res.status(400).json({ error: `source must be one of: ${MOVIE_SOURCES.join(', ')}` })
        return
    }
    if (typeof id !== 'string' || id.trim() === '') {
        res.status(400).json({ error: 'id must be a non-empty string' })
        return
    }

    if (source === 'youtube' && !YOUTUBE_ID.test(id)) {
        res.status(400).json({ error: 'id must be a YouTube video ID' })
        return
    }

    const roomId = await createRoom(source, id)

    res.status(201).json({ roomId })
})

app.get('/rooms/:roomId', async (req, res) => {
    const room = await getRoom(req.params.roomId)

    if (!room) {
        res.status(404).json({ error: 'Room not found' })
        return
    }

    res.json(room)
})

const port = Number(process.env.PORT) || 3000

// Express and Socket.IO share one HTTP server, so one port
const server = createServer(app)
attachSockets(server)

server.listen(port, () => {
    console.log(`Server is running on port ${port}`)
})
