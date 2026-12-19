type RunningJob = { status: "running"; createdAt: number };
type ErrorJob = { status: "error"; error: string; createdAt: number };
type ReadyJob = {
  status: "ready";
  buffer: Buffer;
  fileName: string;
  createdAt: number;
};

export type StoryVideoJob = RunningJob | ErrorJob | ReadyJob;

const TTL_MS = 15 * 60 * 1000;

const globalForJobs = globalThis as unknown as {
  storyVideoJobs?: Map<string, StoryVideoJob>;
};

function jobs(): Map<string, StoryVideoJob> {
  if (!globalForJobs.storyVideoJobs) {
    globalForJobs.storyVideoJobs = new Map();
  }
  return globalForJobs.storyVideoJobs;
}

function prune(): void {
  const now = Date.now();
  for (const [id, job] of jobs()) {
    if (now - job.createdAt > TTL_MS) jobs().delete(id);
  }
}

export function createStoryVideoJob(): string {
  prune();
  const id = crypto.randomUUID();
  jobs().set(id, { status: "running", createdAt: Date.now() });
  return id;
}

export function finishStoryVideoJob(
  id: string,
  buffer: Buffer,
  fileName: string
): void {
  jobs().set(id, {
    status: "ready",
    buffer,
    fileName,
    createdAt: Date.now(),
  });
}

export function failStoryVideoJob(id: string, error: string): void {
  jobs().set(id, { status: "error", error, createdAt: Date.now() });
}

export function readStoryVideoJob(id: string): StoryVideoJob | null {
  prune();
  return jobs().get(id) ?? null;
}
