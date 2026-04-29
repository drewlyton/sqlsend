import { Cron } from 'croner'
import { getScheduledJobs, getJobById } from '#/db/queries/jobs'
import { insertRun } from '#/db/queries/runs'

// ---------------------------------------------------------------------------
// Scheduler — manages in-memory cron instances for scheduled jobs
// ---------------------------------------------------------------------------

/** Map of jobId → active Cron instance. */
const schedules = new Map<string, Cron>()

/**
 * Initialize the scheduler on startup. Loads all enabled scheduled jobs
 * from the database and creates a Cron instance for each one.
 *
 * Must be called after crash recovery and before the worker starts.
 */
export function initScheduler(): void {
  const jobs = getScheduledJobs()

  if (jobs.length === 0) {
    console.log('[scheduler] No scheduled jobs found')
    return
  }

  for (const job of jobs) {
    if (!job.schedule) continue
    createCronForJob(job.id, job.schedule)
  }

  console.log(`[scheduler] Loaded ${schedules.size} schedule(s)`)
}

/**
 * Sync the in-memory cron for a specific job with its current DB state.
 *
 * Call this after creating or updating a job. It will:
 * - Stop the existing cron if one is running
 * - Create a new cron if the job is enabled and has a schedule
 * - Do nothing if the job is disabled, deleted, or has no schedule
 */
export function syncSchedule(jobId: string): void {
  // Always stop the existing cron first
  const existing = schedules.get(jobId)
  if (existing) {
    existing.stop()
    schedules.delete(jobId)
  }

  // Look up current job state
  const job = getJobById(jobId)
  if (!job || !job.schedule || !job.enabled) {
    return
  }

  createCronForJob(job.id, job.schedule)
  console.log(`[scheduler] Synced schedule for job ${jobId}: ${job.schedule}`)
}

/**
 * Remove the cron for a specific job. Call this when a job is deleted
 * or its schedule is removed entirely.
 */
export function removeSchedule(jobId: string): void {
  const existing = schedules.get(jobId)
  if (existing) {
    existing.stop()
    schedules.delete(jobId)
    console.log(`[scheduler] Removed schedule for job ${jobId}`)
  }
}

/**
 * Stop all cron instances. Called during graceful shutdown.
 */
export function stopScheduler(): void {
  for (const [jobId, cron] of schedules) {
    cron.stop()
    schedules.delete(jobId)
  }
  console.log('[scheduler] All schedules stopped')
}

/**
 * Get the number of active schedules (for diagnostics).
 */
export function getActiveScheduleCount(): number {
  return schedules.size
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Create a Cron instance for a job and store it in the schedules map.
 */
function createCronForJob(jobId: string, cronExpression: string): void {
  try {
    const cron = new Cron(cronExpression, () => {
      onCronFire(jobId)
    })

    schedules.set(jobId, cron)
  } catch (err) {
    console.error(
      `[scheduler] Invalid cron expression for job ${jobId}: "${cronExpression}"`,
      err,
    )
  }
}

/**
 * Callback when a cron fires. Inserts a pending run for the worker to pick up.
 */
function onCronFire(jobId: string): void {
  try {
    // Verify the job still exists and is enabled before inserting a run
    const job = getJobById(jobId)
    if (!job || !job.enabled) {
      console.warn(
        `[scheduler] Cron fired for job ${jobId} but job is missing or disabled — removing schedule`,
      )
      removeSchedule(jobId)
      return
    }

    const run = insertRun({ jobId, trigger: 'scheduled' })
    console.log(
      `[scheduler] Scheduled run created: job=${jobId}, run=${run.id}`,
    )
  } catch (err) {
    console.error(`[scheduler] Failed to create scheduled run for job ${jobId}:`, err)
  }
}
