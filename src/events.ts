export type ServerEventType =
  | "job_updated"
  | "jobs_batch"
  | "scrape_status"
  | "ai_status"
  | "stats_updated";

export interface ServerEventPayload {
  type: ServerEventType;
  data: unknown;
  timestamp: number;
}

type Listener = (event: ServerEventPayload) => void;

class AppEventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(type: ServerEventType, data: unknown): void {
    const payload: ServerEventPayload = {
      type,
      data,
      timestamp: Date.now(),
    };
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch {
        // Ignore faulty client stream listener
      }
    }
  }
}

export const eventBus = new AppEventBus();
