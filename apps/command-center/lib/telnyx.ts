// Thin server-only wrapper around the Telnyx REST API. Never throws: callers
// decide what a failed command means for the person on the phone.
const API = 'https://api.telnyx.com/v2'

export function telnyxKey(): string {
  return (process.env.TELNYX_API_KEY ?? '').replace(/[^\x20-\x7E]/g, '').trim()
}

async function post(path: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${telnyxKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      console.error('Telnyx request failed:', path.split('/').pop(), res.status, detail.slice(0, 500))
    }
    return res.ok
  } catch (err) {
    console.error('Telnyx request failed:', path.split('/').pop(), err)
    return false
  }
}

export function sendSms(from: string, to: string, text: string) {
  return post('/messages', { from, to, text })
}

export function callCommand(
  callControlId: string,
  action: 'transfer' | 'answer' | 'speak' | 'hangup',
  body: Record<string, unknown> = {},
) {
  return post(`/calls/${encodeURIComponent(callControlId)}/actions/${action}`, body)
}
