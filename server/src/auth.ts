import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'
import jwt from 'jsonwebtoken'

export type User = {
    id: string
    name: string
}

function readSecret(): string {
    const secret = process.env.JWT_SECRET
    if (!secret) throw new Error('JWT_SECRET is not set')
    return secret
}

// Read once at startup, so a missing secret stops the server immediately
const secret = readSecret()

export function createGuestToken(name: string): string {
    const user: User = { id: randomUUID(), name }
    return jwt.sign(user, secret, { algorithm: 'HS256', expiresIn: '7d' })
}

// Plain function so Socket.IO can use it too
export function verifyToken(token: string): User | null {
    try {
        const payload = jwt.verify(token, secret, { algorithms: ['HS256'] })
        if (typeof payload === 'string') return null

        const { id, name } = payload
        if (typeof id !== 'string' || typeof name !== 'string') return null

        return { id, name }
    } catch {
        // Bad signature, expired or malformed
        return null
    }
}

export const requireAuth: RequestHandler = (req, res, next) => {
    const [scheme, token] = req.headers.authorization?.split(' ') ?? []
    const user = scheme === 'Bearer' && token ? verifyToken(token) : null

    if (!user) {
        res.status(401).json({ error: 'Missing or invalid token' })
        return
    }

    res.locals.user = user
    next()
}
