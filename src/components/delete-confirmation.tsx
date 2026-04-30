import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from '#/components/ui/dialog'

interface DeleteConfirmationProps {
  onConfirm: () => void
  isPending: boolean
  title: string
  description: string
  /** Label for the trigger button. Defaults to "Delete". */
  triggerLabel?: string
}

/**
 * A dialog-based delete confirmation. Trigger is a danger button; the
 * dialog shows a warning with confirm/cancel.
 */
export function DeleteConfirmation({
  onConfirm,
  isPending,
  title,
  description,
  triggerLabel = 'Delete',
}: DeleteConfirmationProps) {
  const [open, setOpen] = useState(false)

  function handleConfirm() {
    onConfirm()
    // Don't close — let the parent handle navigation or state change
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="destructive">
            <Trash2 data-icon="inline-start" />
            {triggerLabel}
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={isPending}
          >
            {isPending && <Loader2 className="animate-spin" data-icon="inline-start" />}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
