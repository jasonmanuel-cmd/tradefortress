import type { LeadTexts } from '@/lib/types'

const C = { text: '#E2E8F0', muted: '#94A3B8', cyan: '#00E5FF', red: '#FF6B6B', border: 'rgba(255,255,255,0.08)' }

const LABELS = [['job', 'Needs'], ['area', 'Where'], ['when', 'How soon'], ['contact', 'Name, best time']] as const

const SMS: Record<string, string> = {
  pending: 'Text not confirmed',
  sent: 'Texted back',
  dispatched: 'Texted back',
  failed: 'Text failed',
  not_configured: 'Texting is off',
  not_needed: 'Texted you first',
  sending: 'Texting now',
  skipped_recent: 'Already texted today',
  skipped_limit: 'Not texted: monthly limit',
  skipped_answered: 'Not texted: you answered',
  skipped_suspended: 'Not texted: account paused',
  skipped_no_number: 'Not texted: blocked number',
  skipped_opted_out: 'Opted out. Do not text.',
}
const CALLS: Record<string, string> = {
  timeout: 'No answer',
  no_answer: 'No answer',
  'no-answer': 'No answer',
  busy: 'Line busy',
  user_busy: 'Line busy',
  call_rejected: 'Declined',
  originator_cancel: 'Caller hung up before you answered',
  canceled: 'Caller hung up before you answered',
  voicemail: 'Went to voicemail',
  text: 'Texted you, no call',
  decline: 'Declined',
  abandoned: 'Caller hung up before you answered',
  hangup: 'Picked up, not accepted',
  forward_failed: "Couldn't reach your phone",
  not_found: "Couldn't reach your phone",
  owner_answered: 'You answered',
  ai_handled: 'AI took the call',
  ai_unanswered: 'AI took the call',
  ai_failed: 'AI had a problem',
}
const ALERTS: Record<string, string> = {
  sent: 'Emailed you',
  sending: 'Email not confirmed',
  failed: 'Email failed',
  not_configured: 'Not sent: email is not connected',
  skipped_limit: 'Not sent: daily limit',
}
export const alertLabel = (status: string) => ALERTS[status] ?? status
export const callLabel = (status: string) => CALLS[status] ?? status.replace(/[_-]/g, ' ')
export const smsLabel = (status: string) => SMS[status] ?? status

export function hasReplies(texts?: LeadTexts | null): texts is LeadTexts {
  return Boolean(texts && (texts.urgent || texts.status === 'stopped' || texts.for_owner.length || Object.keys(texts.answers).length))
}

/** What the customer told us, so the owner knows before calling. */
export default function LeadReplies({ texts }: { texts: LeadTexts }) {
  const extra = texts.for_owner.slice(-5)
  return (
    <div style={{ borderLeft: `3px solid ${texts.urgent ? C.red : C.cyan}`, paddingLeft: '12px', fontSize: '14px', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
      {texts.urgent && <p style={{ margin: 0, color: C.red, fontWeight: 700 }}>Urgent. Call now.</p>}
      {texts.status === 'stopped' && <p style={{ margin: 0, color: C.red, fontWeight: 700 }}>Opted out. Do not text.</p>}
      <dl style={{ margin: 0 }}>
        {LABELS.filter(([key]) => texts.answers[key]).map(([key, label]) => (
          <div key={key} style={{ display: 'flex', gap: '8px' }}>
            <dt style={{ color: C.muted, flexShrink: 0 }}>{label}:</dt>
            <dd style={{ margin: 0, color: C.text, minWidth: 0 }}>{texts.answers[key]}</dd>
          </div>
        ))}
        {extra.length > 0 && (
          <div style={{ display: 'flex', gap: '8px' }}>
            <dt style={{ color: C.muted, flexShrink: 0 }}>Also said:</dt>
            <dd style={{ margin: 0, color: C.text, minWidth: 0 }}>{extra.map((line, i) => <p key={i} style={{ margin: 0 }}>{line}</p>)}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

export function LeadThread({ messages }: { messages: NonNullable<LeadTexts['messages']> }) {
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '10px' }}>
      {messages.map((m) => (
        <li key={m.id} style={{ fontSize: '14px', color: C.text, overflowWrap: 'anywhere', borderTop: `1px solid ${C.border}`, paddingTop: '10px' }}>
          <span style={{ color: m.direction === 'in' ? C.cyan : C.muted, fontWeight: 600, fontSize: '12px', display: 'block' }}>
            {m.direction === 'in' ? 'Customer' : m.sent_ok ? 'Automatic text' : 'Automatic text (failed to send)'} · {new Date(m.created_at).toLocaleString()}
          </span>
          {m.body}
        </li>
      ))}
    </ol>
  )
}
