import { createClient } from 'redis'

export const redis = createClient({
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
})

// Without an 'error' listener, a dropped connection would crash the process
redis.on('error', (err) => console.error('Redis error:', err))

await redis.connect()
