/**
 * Streamline tracks as they are stored in a result and read by the viewer.
 *
 * The tracks are traced on the server (classroom/server/derived.ts) and stored
 * under VTK/derived/, one file per time step, so they travel through the same
 * manifest and file route as the fields. Both sides agree on the layout here.
 *
 * Pure TypeScript — shared by the server and the web app.
 */

/** One time step's tracks, in the layout vtk.js draws polylines from. */
export interface TrackGeometry {
  /** Flat xyz triples. */
  points: number[]
  /** vtk cell array: [count, i0, i1, …, count, …]. */
  lines: number[]
  /** |U| at each point, same order as `points`. */
  speed: number[]
}

/** Stored path of one time step's tracks, relative to the result's VTK directory. */
export function tracksRelPath(timeName: string): string {
  return `derived/streamlines_${timeName}.json`
}

/** The time a stored tracks path belongs to, or null if it is not one. */
export function tracksTime(relPath: string): number | null {
  const match = /^derived\/streamlines_(.+)\.json$/.exec(relPath)
  if (!match) return null
  const time = Number(match[1])
  return Number.isFinite(time) ? time : null
}

/**
 * time → stored path, for the tracks a result holds.
 *
 * A result solved before the tracing step existed simply has none, which is why
 * the viewer keeps its own tracer for the fallback.
 */
export function tracksByTime(relPaths: string[]): Map<number, string> {
  const byTime = new Map<number, string>()
  for (const relPath of relPaths) {
    const time = tracksTime(relPath)
    if (time !== null) byTime.set(time, relPath)
  }
  return byTime
}

/** Steps kept in memory; a run is capped at 60 exported steps, so this holds a whole one. */
const MAX_CACHED_STEPS = 64

function isTrackGeometry(value: unknown): value is TrackGeometry {
  const candidate = value as Partial<TrackGeometry> | null
  return !!candidate && Array.isArray(candidate.points) && Array.isArray(candidate.lines)
    && Array.isArray(candidate.speed)
}

/**
 * The tracks a result holds, fetched one time step at a time.
 *
 * Tracks are small (tens of kilobytes a step) but there is no reason to hold a
 * second copy of a run the viewer has already stepped through, so the cache is
 * bounded and oldest-first.
 */
export class TrackStore {
  private readonly paths: Map<number, string>
  private readonly loaded = new Map<number, TrackGeometry>()
  private readonly inFlight = new Map<number, Promise<TrackGeometry | null>>()

  constructor(relPaths: string[], private readonly fetchText: (relPath: string) => Promise<string>) {
    this.paths = tracksByTime(relPaths)
  }

  /** True when the result was solved with tracing on, so the viewer need not trace. */
  get any(): boolean { return this.paths.size > 0 }

  has(time: number): boolean { return this.paths.has(time) }

  /** The tracks if they are already here; never fetches. */
  cached(time: number): TrackGeometry | null { return this.loaded.get(time) ?? null }

  async load(time: number): Promise<TrackGeometry | null> {
    const ready = this.loaded.get(time)
    if (ready) return ready
    const running = this.inFlight.get(time)
    if (running) return running
    const relPath = this.paths.get(time)
    if (!relPath) return null
    const job = this.fetchText(relPath).then((text) => {
      const parsed: unknown = JSON.parse(text)
      if (!isTrackGeometry(parsed)) return null
      if (this.loaded.size >= MAX_CACHED_STEPS) this.loaded.delete(this.loaded.keys().next().value!)
      this.loaded.set(time, parsed)
      return parsed
    })
    this.inFlight.set(time, job)
    void job.catch(() => null).finally(() => this.inFlight.delete(time))
    return job.catch(() => null)
  }

  /** Warm the steps playback is about to reach. Failures are not interesting here. */
  prefetch(times: number[]): void {
    for (const time of times) if (!this.loaded.has(time)) void this.load(time).catch(() => null)
  }
}
