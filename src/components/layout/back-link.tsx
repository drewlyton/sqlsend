import { Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'

interface BackLinkProps {
  to: string
  params?: Record<string, string>
  label: string
}

export function BackLink({ to, params, label }: BackLinkProps) {
  return (
    <Link
      to={to}
      params={params}
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft className="h-4 w-4" />
      {label}
    </Link>
  )
}
