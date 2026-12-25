'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { PRIMARY_CTA, TRIALS_OPEN } from '@/lib/trials'

export default function LoginPage() {
  const router = useRouter()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('setup') === 'required') {
      setNotice('This deployment is not connected to its database yet. An administrator needs to finish setup.')
    } else if (params.get('created') === '1') {
      setNotice('Your account was created. Sign in with the email and password you just chose.')
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Unable to sign in.')
        setLoading(false)
        return
      }
      const params = new URLSearchParams(window.location.search)
      const requested = params.get('next')
      const safeNext = requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : null
      router.push(safeNext || data.destination || '/crm')
    } catch {
      setError('Unable to reach the login service. Please try again.')
      setLoading(false)
      return
    }
    router.refresh()
  }

  return (
    <main className="min-h-screen overflow-hidden px-4 py-8 md:px-6 md:py-10">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at top left, rgba(0,229,255,0.16), transparent 28%), radial-gradient(circle at 70% 20%, rgba(255,215,0,0.12), transparent 22%), radial-gradient(circle at bottom center, rgba(0,200,83,0.08), transparent 25%)',
        }}
      />

      <div className="relative mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-[30px] p-7 md:p-10 glass-panel surface-glow overflow-hidden relative">
          <div className="absolute inset-0 command-accent opacity-70" />
          <div className="absolute -left-10 bottom-0 h-48 w-48 rounded-full bg-cyan-400/10 blur-3xl" />
          <div className="relative max-w-2xl">
            <div className="flex items-center gap-2 text-xs uppercase tracking-[0.24em]" style={{ color: '#8892A4' }}>
              <span className="inline-flex h-2 w-2 rounded-full bg-[#00E5FF] shadow-[0_0_18px_rgba(0,229,255,0.7)]" />
              Trade Fortress command center
            </div>

            <h1 className="font-display mt-5 text-4xl md:text-6xl font-bold leading-tight" style={{ color: '#F5F7FA' }}>
              Sign in to your
              <span style={{ color: '#00E5FF' }}> command center</span>.
            </h1>

            <p className="mt-5 max-w-xl text-sm md:text-base leading-7" style={{ color: '#A6AEC1' }}>
              See every lead, job, and follow-up in one place. Update your pipeline, manage
              paperwork, and adjust your missed-call auto-reply without calling the office.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-[30px] p-6 md:p-8 glass-panel surface-glow">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-semibold" style={{ color: '#F5F7FA' }}>
              Sign in
            </h2>
            <p className="text-sm mt-2" style={{ color: '#8892A4' }}>
              Use the username or email your administrator set up for you.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Field
              label="Username or email"
              inputProps={{
                type: 'text',
                value: identifier,
                onChange: (e) => setIdentifier(e.target.value),
                required: true,
                autoComplete: 'username',
                placeholder: 'jasonm954',
              }}
            />

            <Field
              label="Password"
              inputProps={{
                type: 'password',
                value: password,
                onChange: (e) => setPassword(e.target.value),
                required: true,
                autoComplete: 'current-password',
                placeholder: '••••••••',
              }}
            />

            <a href="/reset-password"
              style={{ display: 'inline-block', marginTop: '6px', fontSize: '12px', color: '#94A3B8', textDecoration: 'none' }}>
              Forgot password?
            </a>

            {notice && (
              <div
                role="status"
                className="rounded-2xl px-4 py-3 text-sm"
                style={{ background: 'rgba(0,229,255,0.08)', border: '1px solid rgba(0,229,255,0.22)', color: '#8FE9FF' }}
              >
                {notice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-2xl px-4 py-3 text-sm"
                style={{
                  background: 'rgba(255,68,68,0.1)',
                  border: '1px solid rgba(255,68,68,0.25)',
                  color: '#FF6666',
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-2xl font-semibold text-sm mt-2 transition-all"
              style={{
                background: loading ? 'rgba(0,229,255,0.3)' : '#00E5FF',
                color: '#07111f',
                opacity: loading ? 0.8 : 1,
                cursor: loading ? 'not-allowed' : 'pointer',
              }}
            >
              {loading ? 'Signing in...' : 'Enter Command Center'}
            </button>
          </form>

          <div className="mt-6 rounded-2xl p-4" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <p className="text-xs uppercase tracking-[0.22em] mb-2" style={{ color: '#8892A4' }}>
              Access note
            </p>
            <p className="text-sm" style={{ color: '#A6AEC1' }}>
              Accounts are managed by your business administrator. If you need a login, ask them to
              invite you from the admin panel.
            </p>
          </div>

          <div className="mt-4 rounded-2xl p-4 flex items-center justify-between gap-3"
            style={{ background: 'rgba(0,229,255,0.06)', border: '1px solid rgba(0,229,255,0.18)' }}>
            <div>
              <p className="text-xs font-semibold mb-0.5" style={{ color: '#00E5FF' }}>
                New to Trade Fortress?
              </p>
              <p className="text-xs" style={{ color: '#8892A4' }}>
                {TRIALS_OPEN
                  ? 'Start a free trial and we will provision your tracking number and pipeline.'
                  : 'Start with a free written Scorecard. We set up each account with you.'}
              </p>
            </div>
            <Link
              href={PRIMARY_CTA.href}
              className="shrink-0 text-xs font-bold px-3 py-2 rounded-xl transition-all"
              style={{ background: 'rgba(0,229,255,0.15)', color: '#00E5FF', border: '1px solid rgba(0,229,255,0.3)' }}
            >
              {TRIALS_OPEN ? 'Start trial' : 'Get Scorecard'}
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}

function Field({
  label,
  inputProps,
}: {
  label: string
  inputProps: React.InputHTMLAttributes<HTMLInputElement>
}) {
  return (
    <label className="block">
      <span className="block text-sm font-medium mb-2" style={{ color: '#A6AEC1' }}>
        {label}
      </span>
      <input
        {...inputProps}
        className="w-full rounded-2xl px-4 py-3.5 text-sm outline-none transition-all glass-panel"
        style={{
          background: 'rgba(255,255,255,0.05)',
          border: '1px solid rgba(255,255,255,0.1)',
          color: '#E8EAF0',
        }}
        onFocus={(e) => {
          e.target.style.borderColor = 'rgba(0,229,255,0.45)'
          e.target.style.background = 'rgba(255,255,255,0.07)'
        }}
        onBlur={(e) => {
          e.target.style.borderColor = 'rgba(255,255,255,0.1)'
          e.target.style.background = 'rgba(255,255,255,0.05)'
        }}
      />
    </label>
  )
}

function StatChip({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="rounded-2xl p-4" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
      <div className="text-[11px] uppercase tracking-[0.2em] mb-2" style={{ color: '#8892A4' }}>
        {label}
      </div>
      <div className="text-sm font-semibold" style={{ color: accent }}>
        {value}
      </div>
    </div>
  )
}
