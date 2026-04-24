# Slice 4: Scheduled Jobs

## Goal

A user can set a cron schedule on a job, and it runs automatically at the scheduled time without manual intervention.

## Components involved

| Component | Interface subset used |
|-----------|----------------------|
| [App Shell](../components/app-shell.md) | `/jobs/new`, `/jobs/:id`, `createJob`, `updateJob` (schedule fields) |
| [Database](../components/database.md) | `getScheduledJobs`, `insertRun`, `getJobById`, `updateJob` |
| [Job Engine](../components/job-engine.md) | `startEngine` (scheduler init), `syncSchedule`, `removeSchedule` |

Note: the actual run execution reuses everything from Slice 3 (worker loop, runner, providers, connectors). This slice only adds the scheduling trigger.

## Flow

### Setting up a scheduled job

1. User creates or edits a job at `/jobs/new` or `/jobs/:id`
2. In the schedule section, user configures a cron expression (e.g., `0 9 * * 2` = every Tuesday at 9am)
3. UI provides a schedule picker component that shows a human-readable preview: "Every Tuesday at 9:00 AM"
4. User saves the job with `enabled: true`
5. App Shell calls `createJob` or `updateJob` → saves to DB with `schedule` and `enabled` fields
6. After DB write, calls Job Engine's `syncSchedule(jobId)` → updates the in-memory cron

### Engine startup (scheduler initialization)

7. On app startup, `startEngine()` is called
8. Engine runs crash recovery first (handle any stuck `running` runs from before shutdown)
9. Scheduler loads all jobs where `schedule IS NOT NULL AND enabled = true AND deleted_at IS NULL` via `getScheduledJobs()`
10. For each job, creates a `Cron` instance (croner) with the job's cron expression
11. Worker polling loop starts

### Scheduled run trigger

12. Cron fires at the scheduled time
13. Scheduler callback inserts a new `Run` with `status: 'pending'`, `trigger: 'scheduled'`
14. Worker loop picks it up → runs exactly like Slice 3 (query → validate → send → record results)

### Schedule management

15. **Job updated:** User changes the cron expression → `syncSchedule(jobId)` stops the old `Cron` instance, creates a new one with the updated expression
16. **Job disabled:** User toggles `enabled: false` → `syncSchedule(jobId)` stops the `Cron` instance, no new runs are scheduled
17. **Job re-enabled:** User toggles `enabled: true` → `syncSchedule(jobId)` creates a new `Cron` instance
18. **Job deleted (soft):** `deleteJob` sets `deletedAt` + `enabled = false` → `removeSchedule(jobId)` stops the `Cron` instance
19. **Schedule removed:** User clears the schedule field → `updateJob` sets `schedule: null` → `removeSchedule(jobId)`

### Dashboard visibility

20. Jobs list page (`/jobs`) shows schedule info: next scheduled run time, last run status, enabled/disabled badge
21. Job detail page shows schedule with human-readable description + next 3 upcoming run times
22. Run history on the job detail page shows both `manual` and `scheduled` triggers with labels

## Acceptance criteria

- [ ] Can set a cron schedule on a new or existing job
- [ ] Schedule picker shows human-readable preview of the cron expression
- [ ] Scheduled job runs automatically at the configured time
- [ ] Runs triggered by schedule are labeled `trigger: 'scheduled'` vs `trigger: 'manual'`
- [ ] On app startup, all enabled scheduled jobs are loaded and their crons are registered
- [ ] Crash recovery runs before scheduler initialization (stuck runs are handled first)
- [ ] Updating a job's schedule correctly updates the in-memory cron (no stale schedules)
- [ ] Disabling a job stops its schedule without deleting the job
- [ ] Re-enabling a job restarts its schedule
- [ ] Deleting a job (soft delete) stops its schedule
- [ ] Removing a schedule from a job stops the cron without affecting the job
- [ ] Jobs list shows next scheduled run time and enabled/disabled status
- [ ] Job detail shows next 3 upcoming run times
- [ ] Both manual and scheduled runs appear in run history with appropriate labels

## Build order

1. **Job Engine: scheduler** — `scheduler.ts` using `croner`. Implement `syncSchedule`, `removeSchedule`. On cron fire: insert pending run. Startup: load all scheduled jobs, create `Cron` instances.
2. **Job Engine: startup sequence** — `startEngine` ordering: crash recovery → load schedules → start worker loop. `stopEngine` graceful shutdown: stop crons → wait for in-flight runs → stop worker.
3. **Database: add `getScheduledJobs`** — Query helper that returns all enabled, non-deleted jobs with a schedule.
4. **App Shell: schedule picker component** — Cron expression input with human-readable preview. Show next N upcoming run times using croner's `.nextRuns()`. Add to job builder and job edit pages.
5. **App Shell: schedule display** — Jobs list: add columns for schedule, next run, enabled status. Job detail: show schedule info + upcoming runs. Run history: show trigger type badge.
6. **App Shell: enable/disable toggle** — Toggle on job detail page. Calls `updateJob` with `enabled: true/false` → triggers `syncSchedule`.
7. **Integration test** — Create scheduled job → verify cron fires → run executes → results visible. Test: update schedule, disable, re-enable, delete. Test: app restart correctly reloads schedules.
