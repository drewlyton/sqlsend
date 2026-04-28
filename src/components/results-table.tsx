import type { ColumnSchema } from '#/connectors/types'

type ResultsTableProps = {
  columns: ColumnSchema[]
  rows: Record<string, unknown>[]
}

export function ResultsTable({ columns, rows }: ResultsTableProps) {
  if (columns.length === 0) {
    return <p className="text-sm text-gray-500">No columns returned.</p>
  }

  return (
    <div className="overflow-x-auto rounded border border-gray-200">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50">
            {columns.map((col) => (
              <th
                key={col.name}
                className="whitespace-nowrap px-3 py-2 font-medium text-gray-700"
              >
                {col.name}
                <span className="ml-1.5 text-xs font-normal text-gray-400">
                  {col.type}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIdx) => (
            <tr
              key={rowIdx}
              className={
                rowIdx % 2 === 0
                  ? 'border-b border-gray-100'
                  : 'border-b border-gray-100 bg-gray-50/50'
              }
            >
              {columns.map((col) => {
                const value = row[col.name]
                const isNull = value === null || value === undefined
                return (
                  <td
                    key={col.name}
                    className="whitespace-nowrap px-3 py-1.5 font-mono text-xs"
                  >
                    {isNull ? (
                      <span className="text-gray-300">null</span>
                    ) : (
                      String(value)
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
