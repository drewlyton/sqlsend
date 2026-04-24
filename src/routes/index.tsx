import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <div>
      <h2 className="text-3xl font-bold">Welcome to SQLSend</h2>
      <p className="mt-3 text-gray-600">
        Connect your data warehouse, write SQL, and send results anywhere.
      </p>
    </div>
  )
}
