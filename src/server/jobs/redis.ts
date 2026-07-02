import Redis from 'ioredis';

const connectionString = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

export const redis = new Redis(connectionString, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
});

redis.on('error', (error) => {
    console.error('Redis connection error:', error);
});
