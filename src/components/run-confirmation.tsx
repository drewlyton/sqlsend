import { useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Play, XCircle } from 'lucide-react'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from '#/components/ui/dialog'
import { dryRunJobFn } from '#/functions/jobs.functions'
import type { SerializableDryRunResult } from '#/functions/jobs.functions'

interface RunConfirmationProps {
  jobId: string
  templateId: string
  onConfirm: () => void
  isPending: boolean
  trigger: React.ReactNode
}

/**
 * Dialog that auto-runs a dry run on open, shows recipient count and
 * validation status, and requires a checkbox confirmation before sending.
 */
export function RunConfirmation({
  jobId,
  templateId,
  onConfirm,
  isPending,
  trigger,
}: RunConfirmationProps) {
  const [open, setOpen] = useState(false)
  const [confirmed, setConfirmed] = useState(false)

  const dryRun = useMutation({
    mutationFn: () => dryRunJobFn({ data: { id: jobId } }),
  })

  // Auto-run dry run when dialog opens; reset state when it closes
  useEffect(() => {
    if (open) {
      setConfirmed(false)
      dryRun.mutate()
    } else {
      dryRun.reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function handleConfirm() {
    onConfirm()
    setOpen(false)
  }

  const result = dryRun.data as SerializableDryRunResult | undefined
  const isLoading = dryRun.isPending
  const isError = dryRun.isError || (result && 'error' in result && result.error)
  const errorMessage = dryRun.isError
    ? dryRun.error instanceof Error
      ? dryRun.error.message
      : 'Dry run failed'
    : result?.error
  const isValid = result && !result.error && result.valid
  const isInvalid = result && !result.error && !result.valid

  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        {isLoading && (
          <>
            <DialogHeader>
              <DialogTitle>Verifying query...</DialogTitle>
              <DialogDescription>
                Running a dry run to check recipient count and variable mapping.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          </>
        )}

        {isError && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <XCircle className="h-5 w-5 text-destructive" />
                Dry run failed
              </DialogTitle>
              <DialogDescription>
                {errorMessage}
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              The query could not be executed. Fix the issue before sending.
            </p>
            <DialogFooter>
              <DialogClose render={<Button variant="outline">Close</Button>} />
            </DialogFooter>
          </>
        )}

        {isValid && result && (
          <>
            <DialogHeader>
              <DialogTitle>
                Send to {result.rowCount.toLocaleString()} {result.rowCount === 1 ? 'recipient' : 'recipients'}?
              </DialogTitle>
              <DialogDescription>
                Each row returned by the query will receive one email
                using the <span className="font-medium text-foreground">{templateId}</span> template.
              </DialogDescription>
            </DialogHeader>
            <label className="flex items-start gap-3 rounded-md border border-border p-3 text-sm select-none cursor-pointer hover:bg-muted/50">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <span className="text-muted-foreground">
                I have verified the query results and confirmed these recipients should receive this email.
              </span>
            </label>
            <DialogFooter>
              <DialogClose render={<Button variant="outline">Cancel</Button>} />
              <Button
                onClick={handleConfirm}
                disabled={!confirmed || isPending}
              >
                {isPending && <Loader2 className="animate-spin" data-icon="inline-start" />}
                <Play data-icon="inline-start" />
                Send Now
              </Button>
            </DialogFooter>
          </>
        )}

        {isInvalid && result && (
          <>
            <DialogHeader>
              <DialogTitle>
                Send to {result.rowCount.toLocaleString()} {result.rowCount === 1 ? 'recipient' : 'recipients'}?
              </DialogTitle>
              <DialogDescription className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span>
                  Missing variables: <span className="font-mono font-medium text-foreground">{result.missingVariables.join(', ')}</span>.
                  {' '}Some or all sends may fail.
                </span>
              </DialogDescription>
            </DialogHeader>
            <label className="flex items-start gap-3 rounded-md border border-border p-3 text-sm select-none cursor-pointer hover:bg-muted/50">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <span className="text-muted-foreground">
                I understand the risks and want to proceed anyway.
              </span>
            </label>
            <DialogFooter>
              <DialogClose render={<Button variant="outline">Cancel</Button>} />
              <Button
                onClick={handleConfirm}
                disabled={!confirmed || isPending}
              >
                {isPending && <Loader2 className="animate-spin" data-icon="inline-start" />}
                <Play data-icon="inline-start" />
                Send Now
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
      </Dialog>
    </>
  )
}
