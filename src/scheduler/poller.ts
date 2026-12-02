import type { AiPipelineManager } from "../ai/pipeline.ts";
import type { AppDatabase } from "../db/index.ts";
import { eventBus } from "../events.ts";
import { scrapeFreelancerQueries } from "../scrapers/freelancer.ts";
import { scrape99FreelasCategories } from "../scrapers/freelas99.ts";

export type ScrapeTargetPlatform = "all" | "99freelas" | "freelancer";

export class ScrapeScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isScraping = false;
  private lastRunAt: string | null = null;
  private lastError: string | null = null;

  constructor(
    private db: AppDatabase,
    private pipeline: AiPipelineManager,
  ) {}

  getStatus() {
    const settings = this.db.getRuntimeSettings();
    return {
      isScraping: this.isScraping,
      autoPollEnabled: settings.autoPollEnabled,
      intervalMinutes: settings.pollIntervalMinutes,
      lastRunAt: this.lastRunAt,
      lastError: this.lastError,
    };
  }

  start(): void {
    this.stop();
    const settings = this.db.getRuntimeSettings();
    if (!settings.autoPollEnabled) return;

    const ms = Math.max(60_000, settings.pollIntervalMinutes * 60_000);
    this.timer = setInterval(() => {
      void this.runOnce({ triggerAi: true });
    }, ms);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  restart(): void {
    this.start();
  }

  async runOnce(
    options: { triggerAi?: boolean; platform?: ScrapeTargetPlatform } = {
      triggerAi: true,
      platform: "all",
    },
  ) {
    if (this.isScraping) {
      return {
        ok: false,
        alreadyRunning: true,
        fetched: 0,
        inserted: 0,
        errors: [],
      };
    }

    this.isScraping = true;
    const settings = this.db.getRuntimeSettings();
    const target = options.platform ?? "all";
    eventBus.emit("scrape_status", this.getStatus());

    let totalFetched = 0;
    let totalInserted = 0;
    const allErrors: string[] = [];

    try {
      if (target === "all" || target === "99freelas") {
        const runId = this.db.startScrapeRun("99freelas");
        try {
          const { jobs, errors } = await scrape99FreelasCategories({
            categories: settings.freelas99Categories,
            pagesPerCategory: settings.pollPagesPerCategory,
            onProgress: (info) => {
              eventBus.emit("scrape_status", {
                ...this.getStatus(),
                progress: { platform: "99freelas", ...info },
              });
            },
          });

          let inserted = 0;
          for (const job of jobs) {
            if (this.db.upsertScrapedJob(job).inserted) inserted++;
          }

          totalFetched += jobs.length;
          totalInserted += inserted;
          allErrors.push(...errors);

          this.db.finishScrapeRun(runId, {
            fetchedCount: jobs.length,
            insertedCount: inserted,
            status: errors.length > 0 && jobs.length === 0 ? "error" : "success",
            error: errors.length > 0 ? errors.join(" | ") : undefined,
          });
          eventBus.emit("jobs_batch", {
            platform: "99freelas",
            fetched: jobs.length,
            inserted,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          allErrors.push(msg);
          this.db.finishScrapeRun(runId, {
            fetchedCount: 0,
            insertedCount: 0,
            status: "error",
            error: msg,
          });
        }
      }

      if (
        settings.freelancerEnabled &&
        (target === "all" || target === "freelancer")
      ) {
        const runId = this.db.startScrapeRun("freelancer");
        try {
          const { jobs, errors } = await scrapeFreelancerQueries({
            queries: settings.freelancerQueries,
            languages: settings.freelancerLanguages,
            limitPerQuery: 12,
            onProgress: (info) => {
              eventBus.emit("scrape_status", {
                ...this.getStatus(),
                progress: { platform: "freelancer", ...info },
              });
            },
          });

          let inserted = 0;
          for (const job of jobs) {
            if (this.db.upsertScrapedJob(job).inserted) inserted++;
          }

          totalFetched += jobs.length;
          totalInserted += inserted;
          allErrors.push(...errors);

          this.db.finishScrapeRun(runId, {
            fetchedCount: jobs.length,
            insertedCount: inserted,
            status: errors.length > 0 && jobs.length === 0 ? "error" : "success",
            error: errors.length > 0 ? errors.join(" | ") : undefined,
          });
          eventBus.emit("jobs_batch", {
            platform: "freelancer",
            fetched: jobs.length,
            inserted,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          allErrors.push(msg);
          this.db.finishScrapeRun(runId, {
            fetchedCount: 0,
            insertedCount: 0,
            status: "error",
            error: msg,
          });
        }
      }

      this.lastRunAt = new Date().toISOString();
      this.lastError = allErrors.length > 0 ? allErrors.join(" | ") : null;

      eventBus.emit("stats_updated", this.db.getStats());

      if (options.triggerAi !== false) {
        void this.pipeline.processPendingQueue();
      }

      return {
        ok: allErrors.length === 0 || totalFetched > 0,
        alreadyRunning: false,
        fetched: totalFetched,
        inserted: totalInserted,
        errors: allErrors,
      };
    } finally {
      this.isScraping = false;
      eventBus.emit("scrape_status", this.getStatus());
    }
  }
}
