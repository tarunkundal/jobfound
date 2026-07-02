import { matchJobsByAi } from '@/server/ai/matchJobsByAi';
import { AI_MATCH_TTL_SECONDS, buildAIMatchedJobsCacheKey, setCachedData } from '@/server/jobs/dashboardCache';
import { fetchJobsFormPlatformsAndSaveTODB } from '@/server/jobs/fetchJobsFormPlatformsAndSaveTODB';
import { redis } from '@/server/jobs/redis';
import { Job as BullJob, Queue, Worker } from 'bullmq';

export type QueueJobType = 'fetch-jobs' | 'match-jobs-ai';

type FetchJobsPayload = { page?: number; limit?: number };
type MatchJobsPayload = { userId: string; email: string };
type QueueJobPayload = FetchJobsPayload | MatchJobsPayload;

type QueueJobData = {
    type: QueueJobType;
    payload: QueueJobPayload;
};

const queueName = 'jobfound-jobs';

export const jobQueue = new Queue<QueueJobData, unknown, QueueJobType>(queueName, {
    connection: redis,
    defaultJobOptions: {
        removeOnComplete: true,
        removeOnFail: false,
        attempts: 3,
        backoff: {
            type: 'exponential',
            delay: 2000,
        },
    },
});

export async function enqueueJob<T extends QueueJobPayload>(type: QueueJobType, payload: T) {
    const job = await jobQueue.add(type, { type, payload }, {
        jobId: `${type}-${Date.now()}`,
    });

    return {
        id: job.id,
        status: 'queued' as const,
    };
}

export async function getQueueStats() {
    const [waiting, active, completed, failed] = await Promise.all([
        jobQueue.getJobs(['waiting']),
        jobQueue.getJobs(['active']),
        jobQueue.getJobs(['completed']),
        jobQueue.getJobs(['failed']),
    ]);

    return {
        queued: waiting.length,
        processing: active.length,
        completed: completed.length,
        failed: failed.length,
    };
}

export async function getJobStatus(jobId: string) {
    return jobQueue.getJob(jobId);
}

export async function startJobWorker() {
    const worker = new Worker<QueueJobData, unknown, QueueJobType>(
        queueName,
        async (job: BullJob<QueueJobData>) => {
            switch (job.data.type) {
                case 'fetch-jobs': {
                    const payload = job.data.payload as FetchJobsPayload;
                    await fetchJobsFormPlatformsAndSaveTODB({
                        page: payload.page ?? 1,
                        limit: payload.limit ?? 30,
                    });
                    return;
                }
                case 'match-jobs-ai': {
                    const payload = job.data.payload as MatchJobsPayload;
                    const matchedJobs = await matchJobsByAi({ id: payload.userId, email: payload.email });
                    await setCachedData(
                        buildAIMatchedJobsCacheKey(payload.userId),
                        {
                            jobs: matchedJobs,
                            status: matchedJobs.length > 0 ? 'ready' : 'empty',
                        },
                        AI_MATCH_TTL_SECONDS,
                    );
                    return matchedJobs;
                }
                default:
                    throw new Error(`Unsupported queue job type: ${job.data.type}`);
            }
        },
        {
            connection: redis,
            concurrency: 1,
        },
    );

    worker.on('failed', (job, error) => {
        console.error(`BullMQ job failed: ${job?.id}`, error);
    });

    worker.on('error', (error) => {
        console.error('BullMQ worker error:', error);
    });

    return worker;
}

void startJobWorker();
