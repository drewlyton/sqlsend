import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { login } from '#/functions/auth.functions'

export const Route = createFileRoute('/login')({
  component: LoginPage,
})

function LoginPage() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setIsLoading(true)

    try {
      const result = await login({ data: { password } })

      if (result.success) {
        await router.invalidate()
      } else {
        setError(result.error)
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-8">
        <h1 className="mb-1 text-xl font-bold text-foreground">SQLSend</h1>
        <p className="mb-6 text-sm text-muted-foreground">
          Enter the admin password to continue.
        </p>

        <form onSubmit={handleSubmit}>
          <label
            htmlFor="password"
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            Password
          </label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin password"
            required
            autoFocus
            className="mb-4"
          />

          {error && (
            <p className="mb-4 text-sm text-destructive">{error}</p>
          )}

          <Button
            type="submit"
            disabled={isLoading || !password}
            className="w-full"
          >
            {isLoading && <Loader2 className="animate-spin" data-icon="inline-start" />}
            {isLoading ? 'Logging in\u2026' : 'Log in'}
          </Button>
        </form>
      </div>
    </div>
  )
}
