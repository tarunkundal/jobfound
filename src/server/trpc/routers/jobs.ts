import { prisma } from '@/db';
import { generateCoverLetter } from '@/server/ai/generateCoverLetter';
import { matchJobsByAi } from '@/server/ai/matchJobsByAi';
import {
    AI_MATCH_TTL_SECONDS,
    buildAIMatchedJobsCacheKey,
    buildDashboardJobsCacheKey,
    getCachedData,
    setCachedData,
} from '@/server/jobs/dashboardCache';
import { enqueueJob } from '@/server/jobs/jobQueue';
import { Job } from '@prisma/client';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { protectedProcedure, router } from '../trpc';
interface JobCursor {
    createdAt: string;
    id: string;
}

type AIMatchedJobsResponse = {
    jobs: Awaited<ReturnType<typeof matchJobsByAi>>;
    status: 'queued' | 'ready' | 'empty';
};

const cursorSchema = z.object({
    createdAt: z.string().datetime(),
    id: z.string().uuid(),
}).nullish();

export const jobsRouter = router({
    getAllJobs: protectedProcedure.input(
        z.object({
            limit: z.number().min(1).max(100).nullish(),
            cursor: cursorSchema,
        }),
    ).query(async ({ ctx, input }) => {
        const limit = input.limit ?? 20;
        const cursor = input.cursor;
        const cacheKey = buildDashboardJobsCacheKey(ctx.user.id, limit, cursor);
        const cachedResponse = await getCachedData<{
            jobs: Job[];
            nextCursor?: JobCursor;
            backgroundJob: null;
        }>(cacheKey);
        console.log('cached response', cachedResponse);

        if (cachedResponse) {
            return cachedResponse;
        }

        // Used to just fetch & return jobs from db Job table with the filters
        const jobs: Job[] = await prisma.job.findMany({
            take: limit + 1,
            ...(cursor && {
                cursor: {
                    createdAt_id: {
                        createdAt: new Date(cursor.createdAt),
                        id: cursor.id,
                    },
                    // id: cursor.id
                },
                skip: 1,
            }),
            orderBy: [
                // { createdAt: 'desc' },
                { id: 'desc' },
            ],

        });
        let nextCursor: JobCursor | undefined = undefined;
        if (jobs.length > limit) {
            const nextItem = jobs.pop();
            nextCursor = {
                createdAt: nextItem!.createdAt.toISOString(),
                id: nextItem!.id,
            };
        }
        const response = {
            jobs,
            nextCursor,
            backgroundJob: null,
        };

        await setCachedData(cacheKey, response, 60);

        return response;
    }),
    // This runs the AI matching logic
    getJobsWithAIScore: protectedProcedure.query(async ({ ctx }) => {
        const cacheKey = buildAIMatchedJobsCacheKey(ctx.user.id);
        const cachedMatches = await getCachedData<AIMatchedJobsResponse>(cacheKey);

        if (cachedMatches) {
            return cachedMatches;
        }

        void enqueueJob('match-jobs-ai', {
            userId: ctx.user.id,
            email: ctx.user.email ?? '',
        });

        const queuedResponse: AIMatchedJobsResponse = {
            jobs: [],
            status: 'queued',
        };

        await setCachedData(cacheKey, queuedResponse, AI_MATCH_TTL_SECONDS);
        return queuedResponse;
    }),
    getAiCoverLetterForJob: protectedProcedure.input(z.object({ selectedJobId: z.string() })).query(async ({ ctx, input }) => {
        const selectedJob = await prisma.job.findFirst({
            where: { id: input.selectedJobId },
        });
        if (!selectedJob) throw new TRPCError({ code: "NOT_FOUND" });
        const coverLetter = await generateCoverLetter({ userId: ctx.user.id, job: selectedJob })
        return coverLetter
    })
});
