import { redis } from '@/server/jobs/redis';
import superjson from 'superjson';

const DEFAULT_TTL_SECONDS = 60;
const AI_MATCH_TTL_SECONDS = 300;

type DashboardCursor = {
    createdAt: string;
    id: string;
};

export async function getCachedData<T>(key: string): Promise<T | null> {
    const raw = await redis.get(key);
    if (!raw) {
        return null;
    }

    try {
        return superjson.parse<T>(raw);
    } catch (error) {
        console.warn('Failed to parse Redis cache payload', error);
        return null;
    }
}

export async function setCachedData<T>(key: string, value: T, ttlSeconds = DEFAULT_TTL_SECONDS) {
    const serialized = superjson.stringify(value);
    await redis.setex(key, ttlSeconds, serialized);
}

export function buildDashboardJobsCacheKey(userId: string, limit: number, cursor?: DashboardCursor | null) {
    const cursorKey = cursor ? `${cursor.createdAt}:${cursor.id}` : 'none';
    return `dashboard:jobs:${userId}:${limit}:${cursorKey}`;
}

export function buildAIMatchedJobsCacheKey(userId: string) {
    return `dashboard:ai-matches:${userId}`;
}

export { AI_MATCH_TTL_SECONDS, DEFAULT_TTL_SECONDS };

