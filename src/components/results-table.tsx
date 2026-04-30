import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import type { ColumnSchema } from '#/connectors/types'

type ResultsTableProps = {
  columns: ColumnSchema[]
  rows: Record<string, unknown>[]
}

export function ResultsTable({ columns, rows }: ResultsTableProps) {
  if (columns.length === 0) {
    return <p className="text-sm text-muted-foreground">No columns returned.</p>
  }

  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow className="border-border bg-muted/30">
            {columns.map((col) => (
              <TableHead key={col.name} className="h-auto px-3 py-2">
                {col.name}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {col.type}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, rowIdx) => (
            <TableRow
              key={rowIdx}
              className={rowIdx % 2 !== 0 ? 'bg-muted/20' : ''}
            >
              {columns.map((col) => {
                const value = row[col.name]
                const isNull = value === null || value === undefined
                return (
                  <TableCell
                    key={col.name}
                    className="px-3 py-1.5 font-mono text-xs"
                  >
                    {isNull ? (
                      <span className="text-muted-foreground/50">null</span>
                    ) : (
                      String(value)
                    )}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
