'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getBrowserSession, signOut } from '@/lib/auth-browser'
import { formatPhone } from '@/lib/utils'
import { RECEPTIONIST_LABELS, RECEPTIONIST_MODES, receptionistMode, type ReceptionistMode } from '@/lib/receptionist'
import Navbar from '@/components/Navbar'

const COLORS = {
  bg: '#050814', cyan: '#00E5FF', gold: '#FFD700',
  green: '#00FF88', text: '#E2E8F0', muted: '#94A3B8',
  panel: 'rgba(255,255,255,0.03)', border: 'rgba(255,255,255,0.08)',
}

const PANEL: React.CSSProperties = {
  background: COLORS.panel, border: `1px solid ${COLORS.border}`,
  borderRadius: '20px', padding: '24px',
}
const INPUT: React.CSSProperties = {
  background: 'rgba(255,255,255,0.05)', border: `1px solid ${COLORS.border}`,
  borderRadius: '10px', padding: '12px 16px', color: COLORS.text,
  fontSize: '14px', outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit',
}

export default function CrmSettings() {
  const router = useRouter()

  const [loading, setLoading] = useState(true)
  const [bizName, setBizName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState<{ provisioned?: string; forwarding?: string }>({})
  const [smsBody, setSmsBody] = useState('')
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<ReceptionistMode>('off')
  const [modeSaving, setModeSaving] = useState(false)
  const [modeSaved, setModeSaved] = useState(false)
  const [modeError, setModeError] = useState('')
  const [alerts, setAlerts] = useState(true)
  const [emailReady, setEmailReady] = useState(false)
  const [alertSaving, setAlertSaving] = useState(false)
  const [alertNote, setAlertNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  const fetchData = useCallback(async () => {
    const session = await getBrowserSession()
    if (!session) { router.push('/signon'); return }

    const res = await fetch('/api/client/template')
    if (!res.ok) { router.push('/crm'); return }
    const data = await res.json()

    setBizName(data.client?.business_name ?? '')
    setEmail(session.user.email ?? '')
    setPhone({
      provisioned: data.telephony?.provisioned_phone_number,
      forwarding: data.telephony?.forwarding_phone_number,
    })
    setSmsBody(data.template?.sms_body ?? '')
    setMode(receptionistMode(data.telephony?.receptionist_mode))
    setAsking(data.telephony?.ask_questions === true)
    setAlerts(data.client?.lead_alerts !== false)
    setEmailReady(data.email_ready === true)
    setLoading(false)
  }, [router])

  useEffect(() => { fetchData() }, [fetchData])

  const handleSave = async () => {
    setSaving(true)
    setError('')
    setSaved(false)
    const res = await fetch('/api/client/template', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sms_body: smsBody }),
    })
    if (!res.ok) { const d = await res.json(); setError(d.error) }
    else { setSaved(true); setTimeout(() => setSaved(false), 2500) }
    setSaving(false)
  }

  const handleModeSave = async () => {
    setModeSaving(true); setModeError(''); setModeSaved(false)
    try {
      const res = await fetch('/api/client/template', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ receptionist_mode: mode }) })
      if (!res.ok) { const data = await res.json(); setModeError(data.error || 'Could not save the receptionist setting.'); return }
      setModeSaved(true); setTimeout(() => setModeSaved(false), 2500)
    } catch { setModeError('Network error. Please try again.') }
    finally { setModeSaving(false) }
  }

  const handleAlerts = async (next: boolean) => {
    setAlerts(next); setAlertSaving(true); setAlertNote(null)
    let problem = ''
    try {
      const res = await fetch('/api/client/template', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lead_alerts: next }) })
      if (!res.ok) problem = (await res.json().catch(() => ({}))).error || 'Could not save the alert setting.'
    } catch { problem = 'Network error. Please try again.' }
    if (problem) setAlerts(!next)
    setAlertNote({ ok: !problem, text: problem || 'Saved ✓' })
    setAlertSaving(false)
  }

  const handleSignOut = async () => {
    setSigningOut(true)
    await signOut()
    router.push('/signon')
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: COLORS.bg }}>
        <div className="w-10 h-10 rounded-full border-2 animate-spin" style={{ borderColor: COLORS.cyan, borderTopColor: 'transparent' }} />
      </div>
    )
  }

  return (
    <div className="min-h-screen" style={{ background: COLORS.bg }}>
      <Navbar />
      <main id="main-content" tabIndex={-1} className="relative pt-22 pb-24 px-4 max-w-2xl mx-auto">
        <div style={{ marginBottom: '28px' }}>
          <a href="/crm" style={{ color: COLORS.muted, fontSize: '13px', textDecoration: 'none' }}>← CRM Dashboard</a>
          <h1 className="font-display text-3xl font-bold mt-2" style={{ color: COLORS.text }}>Settings</h1>
        </div>

        {/* Business Info */}
        <div style={{ ...PANEL, marginBottom: '16px' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 600, color: COLORS.cyan }}>Business Info</h2>
          <div style={{ display: 'grid', gap: '8px', fontSize: '14px' }}>
            <div><span style={{ color: COLORS.muted }}>Name:</span> <span style={{ color: COLORS.text }}>{bizName}</span></div>
            <div><span style={{ color: COLORS.muted }}>Email:</span> <span style={{ color: COLORS.text }}>{email}</span></div>
          </div>
        </div>

        {/* Phone Config */}
        <div style={{ ...PANEL, marginBottom: '16px' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 600, color: COLORS.cyan }}>Phone Configuration</h2>
          <div style={{ display: 'grid', gap: '8px', fontSize: '14px' }}>
            <div>
              <span style={{ color: COLORS.muted }}>Tracking Number:</span>{' '}
              <span style={{ color: COLORS.cyan, fontFamily: 'monospace' }}>{phone.provisioned ? formatPhone(phone.provisioned) : 'Not configured'}</span>
            </div>
            <div>
              <span style={{ color: COLORS.muted }}>Forwards To:</span>{' '}
              <span style={{ color: COLORS.text }}>{phone.forwarding ? formatPhone(phone.forwarding) : 'Not configured'}</span>
            </div>
          </div>
          <p style={{ fontSize: '12px', color: COLORS.muted, margin: '12px 0 0' }}>
            Customers call your tracking number. If you miss it, they get your auto-SMS and the lead appears in your CRM.
          </p>
        </div>

        <div style={{ ...PANEL, marginBottom: '16px' }}>
          <h2 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 600, color: COLORS.cyan }}>AI Receptionist</h2>
          <p style={{ fontSize: '13px', color: COLORS.muted, margin: '0 0 12px' }}>
            AI modes require a SignalWire tracking number. The owner can still take calls; if no person answers, callers can get a text back.
          </p>
          <label htmlFor="receptionist-mode" style={{ color: COLORS.muted, fontSize: '13px' }}>Call handling</label>
          <select id="receptionist-mode" value={mode} onChange={e => setMode(e.target.value as ReceptionistMode)} style={{ ...INPUT, marginTop: '6px' }}>
            {RECEPTIONIST_MODES.map(value => <option key={value} value={value}>{RECEPTIONIST_LABELS[value]}</option>)}
          </select>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' }}>
            <button onClick={handleModeSave} disabled={modeSaving || !phone.provisioned} style={{ padding: '10px 24px', borderRadius: '10px', fontSize: '14px', fontWeight: 700, border: 'none', cursor: modeSaving || !phone.provisioned ? 'not-allowed' : 'pointer', background: COLORS.cyan, color: '#050814' }}>
              {modeSaving ? 'Saving…' : 'Save Call Handling'}
            </button>
            {modeSaved && <span style={{ color: COLORS.green, fontSize: '13px' }}>Saved ✓</span>}
            {modeError && <span role="alert" style={{ color: '#FF8A8A', fontSize: '13px' }}>{modeError}</span>}
          </div>
        </div>

        <div style={{ ...PANEL, marginBottom: '16px' }}>
          <h2 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 600, color: COLORS.cyan }}>Lead alerts</h2>
          <label style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '44px', fontSize: '14px', color: COLORS.text, cursor: 'pointer' }}>
            <input type="checkbox" checked={alerts} disabled={alertSaving} onChange={e => handleAlerts(e.target.checked)} style={{ width: '20px', height: '20px', flexShrink: 0, accentColor: COLORS.cyan }} />
            Email me when a lead is urgent or ready to call
          </label>
          <p style={{ fontSize: '13px', color: COLORS.muted, margin: '4px 0 0', overflowWrap: 'anywhere' }}>
            {emailReady ? `Alerts go to ${email}.` : 'Email is not connected yet, so no alerts are going out. Check your leads here for now.'}
          </p>
          {alertNote && <p role={alertNote.ok ? 'status' : 'alert'} style={{ margin: '8px 0 0', fontSize: '13px', color: alertNote.ok ? COLORS.green : '#FF8A8A' }}>{alertNote.text}</p>}
        </div>

        {/* Plan & billing */}
        <div style={{ ...PANEL, marginBottom: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 600, color: COLORS.cyan }}>Plan &amp; Billing</h2>
              <p style={{ margin: 0, fontSize: '13px', color: COLORS.muted }}>
                {bizName || 'Your business'} · upgrade, change plans, or update your payment method.
              </p>
            </div>
            <a href="/crm/billing" style={{
              borderRadius: '10px', padding: '10px 16px', fontSize: '13px', fontWeight: 700,
              background: 'rgba(0,229,255,0.12)', color: COLORS.cyan,
              border: '1px solid rgba(0,229,255,0.3)', textDecoration: 'none', whiteSpace: 'nowrap',
            }}>
              Manage plan →
            </a>
          </div>
        </div>

        {/* SMS Template */}
        <div style={{ ...PANEL, marginBottom: '16px' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 600, color: COLORS.cyan }}>Auto-Reply SMS Template</h2>
          <p style={{ fontSize: '13px', color: COLORS.muted, margin: '0 0 12px' }}>
            {asking && mode === 'off'
              ? 'Follow-up questions are on for your number, so callers get the four questions instead of this message.'
              : 'This message is sent automatically when you miss a call.'}
          </p>
          <textarea value={smsBody} onChange={e => setSmsBody(e.target.value)}
            style={{ ...INPUT, minHeight: '100px', resize: 'vertical' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' }}>
            <button onClick={handleSave} disabled={saving || !smsBody.trim()}
              style={{
                padding: '10px 24px', borderRadius: '10px', fontSize: '14px', fontWeight: 700,
                border: 'none', cursor: (saving || !smsBody.trim()) ? 'not-allowed' : 'pointer',
                background: saving ? 'rgba(0,229,255,0.2)' : COLORS.cyan, color: '#050814',
              }}>
              {saving ? 'Saving…' : 'Save Template'}
            </button>
            {saved && <span style={{ color: COLORS.green, fontSize: '13px' }}>Saved ✓</span>}
            {error && <span role="alert" style={{ color: '#FF8A8A', fontSize: '13px' }}>{error}</span>}
          </div>
        </div>

        {/* Sign out */}
        <button onClick={handleSignOut} disabled={signingOut}
          style={{
            padding: '10px 20px', borderRadius: '10px', fontSize: '13px', fontWeight: 600,
            border: `1px solid ${COLORS.border}`, background: 'transparent',
            color: COLORS.muted, cursor: 'pointer', marginTop: '8px',
          }}>
          {signingOut ? 'Signing out…' : 'Sign Out'}
        </button>
      </main>
    </div>
  )
}
