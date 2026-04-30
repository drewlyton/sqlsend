import type { ReactNode } from 'react'

interface DetailGridItem {
  label: string
  value: ReactNode
}

interface DetailGridProps {
  items: DetailGridItem[]
  /** Number of columns on sm+ breakpoint. Defaults to 3. */
  columns?: 2 | 3 | 4
}

const colsClass = {
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
}

export function DetailGrid({ items, columns = 3 }: DetailGridProps) {
  return (
    <dl className={`grid grid-cols-2 gap-x-6 gap-y-3 text-sm ${colsClass[columns]}`}>
      {items.map((item) => (
        <div key={item.label}>
          <dt className="font-medium text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}
