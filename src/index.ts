import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Elysia } from "elysia";
import { AiPipelineManager } from "./ai/pipeline.ts";
import { DiscordHubBot } from "./bot/discord.ts";
import {
  HOST,
  PORT,
  readSystemBio,
  writeSystemBio,
} from "./config.ts";
import { appDb, type AppDatabase } from "./db/index.ts";
import { eventBus } from "./events.ts";
import { ScrapeScheduler, type ScrapeTargetPlatform } from "./scheduler/poller.ts";
import {
  buildUpworkBookmarklet,
  buildUpworkUserscript,
  parseUpworkDrop,
} from "./scrapers/upwork.ts";
import {
  build99FreelasPrefillBookmarklet,
  buildWorkanaBookmarklet,
  buildWorkanaUserscript,
  parseWorkanaDrop,
} from "./scrapers/workana.ts";
import type { JobStatus, MatchedProfile, Platform, ScrapedJobInput } from "./types.ts";

const PUBLIC_DIR = resolve(import.meta.dir, "public");

function readPublicAsset(filename: string): string {
  const fullPath = resolve(PUBLIC_DIR, filename);
  if (!existsSync(fullPath)) return "";
  return readFileSync(fullPath, "utf-8");
}

function applyCorsHeaders(set: { headers: Record<string, string | number> }) {
  set.headers["Access-Control-Allow-Origin"] = "*";
  set.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
  set.headers["Access-Control-Allow-Headers"] =
    "Content-Type, Authorization, X-Requested-With";
  set.headers["Access-Control-Allow-Private-Network"] = "true";
}

export interface AppDependencies {
  db: AppDatabase;
  pipeline: AiPipelineManager;
  scheduler: ScrapeScheduler;
  discord: DiscordHubBot;
}

export function createApp(deps?: Partial<AppDependencies>) {
  const db = deps?.db ?? appDb;
  const discord = deps?.discord ?? new DiscordHubBot(db);
  const pipeline =
    deps?.pipeline ??
    new AiPipelineManager(db, {
      onJobApproved: (job) => discord.publishApprovedJob(job),
    });
  const scheduler = deps?.scheduler ?? new ScrapeScheduler(db, pipeline);

  const ingestDrop = async (platform: Platform, parsedJobs: ScrapedJobInput[]) => {
    const runId = db.startScrapeRun(platform);

    let inserted = 0;
    const savedIds: number[] = [];

    for (const item of parsedJobs) {
      const res = db.upsertScrapedJob(item);
      if (res.inserted) {
        inserted++;
        savedIds.push(res.job.id);
      }
    }

    db.finishScrapeRun(runId, {
      fetchedCount: parsedJobs.length,
      insertedCount: inserted,
      status: "success",
    });

    eventBus.emit("stats_updated", db.getStats());
    eventBus.emit("jobs_batch", {
      platform,
      fetched: parsedJobs.length,
      inserted,
    });

    if (inserted > 0) {
      void pipeline.processPendingQueue();
    }

    return {
      ok: true,
      platform,
      totalParsed: parsedJobs.length,
      inserted,
      jobIds: savedIds,
    };
  };

  const handleWorkanaDrop = (rawBody: unknown) =>
    ingestDrop("workana", parseWorkanaDrop(rawBody));

  const handleUpworkDrop = (rawBody: unknown) =>
    ingestDrop("upwork", parseUpworkDrop(rawBody));

  const app = new Elysia()
    .onBeforeHandle(({ set }) => {
      applyCorsHeaders(set);
    })
    .onAfterHandle(({ set }) => {
      applyCorsHeaders(set);
    })
    .options("/*", ({ set }) => {
      applyCorsHeaders(set);
      set.status = 204;
      return "";
    })
    .get("/", ({ set }) => {
      set.headers["Content-Type"] = "text/html; charset=utf-8";
      return readPublicAsset("index.html");
    })
    .get("/styles.css", ({ set }) => {
      set.headers["Content-Type"] = "text/css; charset=utf-8";
      return readPublicAsset("styles.css");
    })
    .get("/app.js", ({ set }) => {
      set.headers["Content-Type"] = "application/javascript; charset=utf-8";
      return readPublicAsset("app.js");
    })
    .get("/health", () => ({
      ok: true,
      timestamp: Date.now(),
      scheduler: scheduler.getStatus(),
      ai: pipeline.getStatus(),
      discord: discord.getStatus(),
    }))
    .get("/api/stats", () => ({
      stats: db.getStats(),
      scheduler: scheduler.getStatus(),
      ai: pipeline.getStatus(),
      discord: discord.getStatus(),
    }))
    .get("/api/jobs", ({ query }) => {
      const status = (query.status as JobStatus | "all" | undefined) || "all";
      const profile =
        (query.profile as MatchedProfile | "all" | undefined) || "all";
      const platform = (query.platform as Platform | "all" | undefined) || "all";
      const q = query.q || "";
      const minConfidence = query.minConfidence
        ? Number(query.minConfidence)
        : undefined;
      const sort = query.sort === "recent" ? "recent" : "score";
      const limit = query.limit ? Number(query.limit) : 120;

      return {
        jobs: db.listJobs({
          status,
          profile,
          platform,
          q,
          minConfidence,
          sort,
          limit,
        }),
      };
    })
    .post("/api/jobs/recalculate-scores", () => {
      const updatedCount = db.recalculateActiveScores();
      eventBus.emit("stats_updated", db.getStats());
      eventBus.emit("jobs_batch", { recalculated: updatedCount });
      return { ok: true, updatedCount };
    })
    .get("/api/jobs/:id", ({ params, set }) => {
      const id = Number(params.id);
      const job = db.getJobById(id);
      if (!job) {
        set.status = 404;
        return { error: "Vaga não encontrada" };
      }
      return { job };
    })
    .post("/api/scrape/run", async ({ query }) => {
      const wait = query.wait === "true";
      const rawPlatform = query.platform;
      const platform: ScrapeTargetPlatform =
        rawPlatform === "99freelas" || rawPlatform === "freelancer"
          ? rawPlatform
          : "all";

      if (wait) {
        return await scheduler.runOnce({ triggerAi: true, platform });
      }
      void scheduler.runOnce({ triggerAi: true, platform });
      return { ok: true, started: true, platform, scheduler: scheduler.getStatus() };
    })
    .post("/api/ai/reprocess", ({ query }) => {
      const includeHeuristic = query.includeHeuristic === "true";
      void pipeline.processPendingQueue({
        includeHeuristicFallback: includeHeuristic,
      });
      return { ok: true, started: true, ai: pipeline.getStatus() };
    })
    .post("/api/jobs/:id/analyze", async ({ params, body, set }) => {
      const id = Number(params.id);
      const payload = (body || {}) as {
        forceStage2?: boolean;
        generateProposal?: boolean;
      };
      try {
        const updated = await pipeline.analyzeSingleJob(id, {
          forceStage2: payload.forceStage2 !== false,
          generateProposal: Boolean(payload.generateProposal),
        });
        if (!updated) {
          set.status = 404;
          return { error: "Vaga não encontrada" };
        }
        eventBus.emit("stats_updated", db.getStats());
        return { ok: true, job: updated };
      } catch (err) {
        set.status = 500;
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
    .post("/api/jobs/:id/proposal", async ({ params, set }) => {
      const id = Number(params.id);
      try {
        const updated = await pipeline.analyzeSingleJob(id, {
          generateProposal: true,
          forceStage2: false,
        });
        if (!updated) {
          set.status = 404;
          return { error: "Vaga não encontrada" };
        }
        eventBus.emit("stats_updated", db.getStats());
        return { ok: true, job: updated };
      } catch (err) {
        set.status = 500;
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
    .post("/api/jobs/:id/claim", async ({ params, body, set }) => {
      const id = Number(params.id);
      const payload = (body || {}) as {
        user?: string;
        proposalText?: string;
      };
      const result = db.claimJob(
        id,
        payload.user || "Membro",
        payload.proposalText,
      );

      if (!result.ok || !result.job) {
        set.status = result.job ? 409 : 404;
        return { ok: false, error: result.reason, job: result.job };
      }

      eventBus.emit("job_updated", result.job);
      eventBus.emit("stats_updated", db.getStats());
      void discord.syncJobMessage(result.job);

      return { ok: true, job: result.job };
    })
    .post("/api/jobs/:id/status", async ({ params, body, set }) => {
      const id = Number(params.id);
      const payload = (body || {}) as {
        status?: JobStatus;
        discardReason?: string;
        proposalText?: string;
      };
      if (!payload.status) {
        set.status = 400;
        return { error: "status obrigatório" };
      }

      const updated = db.updateJobStatus(id, payload.status, {
        discardReason: payload.discardReason,
        discardSource: payload.status === "discarded" ? "manual" : undefined,
        proposalText: payload.proposalText,
      });

      if (!updated) {
        set.status = 404;
        return { error: "Vaga não encontrada" };
      }

      eventBus.emit("job_updated", updated);
      eventBus.emit("stats_updated", db.getStats());
      void discord.syncJobMessage(updated);

      return { ok: true, job: updated };
    })
    .post("/workana-drop", ({ body }) => handleWorkanaDrop(body))
    .post("/api/workana-drop", ({ body }) => handleWorkanaDrop(body))
    .post("/upwork-drop", ({ body }) => handleUpworkDrop(body))
    .post("/api/upwork-drop", ({ body }) => handleUpworkDrop(body))
    .get("/api/automation/scripts", ({ request }) => {
      const origin = new URL(request.url).origin;
      return {
        endpoint: `${origin}/workana-drop`,
        workanaEndpoint: `${origin}/workana-drop`,
        upworkEndpoint: `${origin}/upwork-drop`,
        workanaBookmarklet: buildWorkanaBookmarklet(origin),
        upworkBookmarklet: buildUpworkBookmarklet(origin),
        freelas99PrefillBookmarklet: build99FreelasPrefillBookmarklet(),
        userscriptUrl: `${origin}/scripts/workana-sync.user.js`,
        workanaUserscriptUrl: `${origin}/scripts/workana-sync.user.js`,
        upworkUserscriptUrl: `${origin}/scripts/upwork-sync.user.js`,
      };
    })
    .get("/scripts/workana-sync.user.js", ({ request, set }) => {
      const origin = new URL(request.url).origin;
      set.headers["Content-Type"] = "application/javascript; charset=utf-8";
      return buildWorkanaUserscript(origin);
    })
    .get("/scripts/upwork-sync.user.js", ({ request, set }) => {
      const origin = new URL(request.url).origin;
      set.headers["Content-Type"] = "application/javascript; charset=utf-8";
      return buildUpworkUserscript(origin);
    })
    .get("/api/settings", () => ({
      settings: db.getRuntimeSettings(),
      systemBio: readSystemBio(),
    }))
    .put("/api/settings", ({ body }) => {
      const payload = (body || {}) as {
        collectiveName?: string;
        geminiModel?: string;
        geminiApiKey?: string;
        pollIntervalMinutes?: number;
        pollPagesPerCategory?: number;
        freelas99Categories?: string[];
        freelancerEnabled?: boolean;
        freelancerQueries?: string[];
        freelancerLanguages?: string[];
        minConfidence?: number;
        autoPollEnabled?: boolean;
        systemBio?: string;
      };

      if (typeof payload.systemBio === "string" && payload.systemBio.trim()) {
        writeSystemBio(payload.systemBio);
      }

      const settings = db.saveRuntimeSettings(payload);
      scheduler.restart();
      eventBus.emit("scrape_status", scheduler.getStatus());

      return {
        ok: true,
        settings,
        systemBio: readSystemBio(),
      };
    })
    .get("/api/events", ({ request, set }) => {
      set.headers["Content-Type"] = "text/event-stream; charset=utf-8";
      set.headers["Cache-Control"] = "no-cache";
      set.headers["Connection"] = "keep-alive";

      const encoder = new TextEncoder();
      let cleanup: (() => void) | null = null;

      const stream = new ReadableStream({
        start(controller) {
          const send = (event: string, data: unknown) => {
            try {
              const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
              controller.enqueue(encoder.encode(payload));
            } catch {
              cleanup?.();
            }
          };

          send("connected", {
            stats: db.getStats(),
            scheduler: scheduler.getStatus(),
            ai: pipeline.getStatus(),
          });

          const unsubscribe = eventBus.subscribe((evt) => {
            send(evt.type, evt.data);
          });

          const ping = setInterval(() => {
            send("ping", { ts: Date.now() });
          }, 20_000);

          cleanup = () => {
            clearInterval(ping);
            unsubscribe();
            try {
              controller.close();
            } catch {
              // already closed
            }
          };

          request.signal.addEventListener("abort", () => {
            cleanup?.();
          });
        },
        cancel() {
          cleanup?.();
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "Access-Control-Allow-Origin": "*",
        },
      });
    });

  return { app, db, pipeline, scheduler, discord };
}

if (import.meta.main) {
  const { app, pipeline, scheduler, discord } = createApp();
  app.listen({ port: PORT, hostname: HOST });
  console.log(`[99-scrapper v2] Painel online em http://localhost:${PORT}`);

  void discord.start();
  scheduler.start();

  // Initial lightweight background boot poll after 1.5s if database has zero jobs
  setTimeout(() => {
    const stats = appDb.getStats();
    if (stats.total === 0) {
      void scheduler.runOnce({ triggerAi: true });
    } else if (stats.pending_ai > 0) {
      void pipeline.processPendingQueue();
    }
  }, 1500);
}
