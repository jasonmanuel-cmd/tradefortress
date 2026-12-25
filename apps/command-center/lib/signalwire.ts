import { createHmac, timingSafeEqual } from 'node:crypto'
import { GOODBYE_MESSAGE, RING_SECONDS, defaultMissedCallSms } from './missed-call.ts'
import { RECEPTIONIST_GREETING, receptionistDetails, receptionistPrompt, type ReceptionistDetails } from './receptionist.ts'
import { cleanMultiline, cleanText, normalizeUsPhone } from './validation.ts'

export const SIGNALWIRE_PATH = '/api/webhook/signalwire'
export const SIGNALWIRE_STEPS = ['missed', 'connected', 'status', 'prompt', 'tool', 'post', 'transfer'] as const
export type SignalWireStep = typeof SIGNALWIRE_STEPS[number]

export type SwmlMethod = Record<string, unknown>
export type Swml = { version: string; sections: { main: SwmlMethod[] } }

export function swml(methods: SwmlMethod[] = []): Swml {
  return { version: '1.0.0', sections: { main: methods } }
}

export function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function callId(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value) ? value : null
}

export function inboundCall(value: unknown) {
  const call = object(value)
  const to = normalizeUsPhone(call.to_number) || normalizeUsPhone(call.to)
  const from = normalizeUsPhone(call.from_number) || normalizeUsPhone(call.from) || 'anonymous'
  return { id: callId(call.call_id), from, to, direction: call.direction, project: call.project_id }
}

export function callFromEvent(value: unknown): string | null {
  const event = object(value)
  return callId(event.call_id) || callId(object(event.params).call_id)
}

export function signalwireOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.SIGNALWIRE_WEBHOOK_ORIGIN || env.NEXT_PUBLIC_APP_URL || 'https://leadshield.live').trim()
  return raw.replace(/\/+$/, '')
}

export function signalwireUrl(origin: string, step?: SignalWireStep, id?: string): string {
  const url = new URL(SIGNALWIRE_PATH, origin)
  if (step) url.searchParams.set('step', step)
  if (id) url.searchParams.set('call', id)
  return url.toString()
}

/** Reconstruct from the configured public origin, never from a forwarded Host header. */
export function signalwireRequestUrl(origin: string, path: string, search: string): string {
  return new URL(`${path}${search}`, origin).toString()
}

function equalHex(actual: string | null, expected: string): boolean {
  if (!actual || !/^[a-f\d]+$/i.test(actual) || actual.length !== expected.length) return false
  try { return timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex')) } catch { return false }
}

export function verifySignalWireSignature(
  url: string,
  rawBody: string,
  headers: { get(name: string): string | null },
  key: string | undefined,
): boolean {
  if (!key?.trim()) return false
  const sha256 = headers.get('x-signalwire-sha256-signature')
  const sha1 = headers.get('x-signalwire-signature')
  if (!sha256 && !sha1) return false
  const algorithm = sha256 ? 'sha256' : 'sha1'
  const expected = createHmac(algorithm, key.trim()).update(`${url}${rawBody}`).digest('hex')
  return equalHex(sha256 || sha1, expected)
}

export function missedCause(value: unknown): string {
  const cause = cleanText(value, 50).toLowerCase().replace(/[^a-z_]/g, '_')
  const mapping: Record<string, string> = {
    noanswer: 'no_answer', no_answer: 'no_answer', timeout: 'no_answer', busy: 'busy', user_busy: 'busy',
    decline: 'decline', declined: 'decline', call_rejected: 'decline', cancel: 'abandoned', canceled: 'abandoned',
    originator_cancel: 'abandoned', abandoned: 'abandoned', notfound: 'not_found', not_found: 'not_found',
    error: 'forward_failed', forward_failed: 'forward_failed', voicemail: 'voicemail', hangup: 'hangup',
  }
  return mapping[cause] || 'no_answer'
}

export function ownerConfirm(businessName: string, statusUrl?: string): SwmlMethod[] {
  const business = cleanText(businessName, 100) || 'your business'
  return [
    { prompt: { play: `say:This is Trade Fortress. A caller is waiting for ${business}. Press 1 to connect.`, max_digits: 1, digit_timeout: 6, initial_timeout: 6, say_language: 'en-US', ...(statusUrl ? { status_url: statusUrl } : {}) } },
    { switch: { variable: 'prompt_value', case: { '1': [{ set: { owner_confirmed: true } }] }, default: [{ hangup: { reason: 'decline' } }] } },
  ]
}

export function ringOwnerSwml(options: { origin: string; id: string; owner: string; tracking: string; business: string }): Swml {
  return swml([
    { answer: {} },
    { connect: {
      to: options.owner,
      from: options.tracking,
      timeout: RING_SECONDS,
      confirm_timeout: 15,
      confirm: ownerConfirm(options.business, signalwireUrl(options.origin, 'prompt', options.id)),
      status_url: signalwireUrl(options.origin, 'status', options.id),
      call_state_url: signalwireUrl(options.origin, 'status', options.id),
      call_state_events: ['answered', 'ended'],
      result: { case: {
        connected: [{ transfer: { dest: signalwireUrl(options.origin, 'connected', options.id) } }],
        failed: [{ transfer: { dest: signalwireUrl(options.origin, 'missed', options.id), params: { cause: '%{vars.connect_failed_reason}' } } }],
      } },
    } },
  ])
}

export function goodbyeSwml(): Swml {
  return swml([{ answer: {} }, { play: { url: `say:${GOODBYE_MESSAGE}` } }, { hangup: {} }])
}

export function hangupSwml(): Swml { return swml([{ hangup: {} }]) }

const LEAD_PROPERTIES = {
  name: { type: 'string', description: 'Caller’s name, only if provided.' },
  job: { type: 'string', description: 'What work or service the caller requested.' },
  area: { type: 'string', description: 'City or ZIP code the caller gave.' },
  timing: { type: 'string', description: 'When the caller needs service, in their words.' },
  callback_time: { type: 'string', description: 'A good callback time the caller gave.' },
  callback_phone: { type: 'string', description: 'A US callback number the caller explicitly gave when caller ID is unavailable; not SMS consent.' },
  urgent: { type: 'boolean', description: 'True only if the caller described immediate danger or urgent work.' },
  summary: { type: 'string', description: 'A short factual summary, without unverified details.' },
}

export function aiSwml(options: {
  origin: string; id: string; business: string; canTransfer: boolean; details?: ReceptionistDetails;
  greeting?: string; model?: string; voice?: string; mode: string; callerKnown?: boolean;
}): Swml {
  const toolUrl = signalwireUrl(options.origin, 'tool', options.id)
  const functions = [
    { function: 'save_lead', description: 'Save or update job details provided by the caller in the CRM.', parameters: { type: 'object', properties: LEAD_PROPERTIES } },
    { function: 'request_callback', description: 'Save an explicit request for the owner to call back; never send a text yourself.', parameters: { type: 'object', properties: { ...LEAD_PROPERTIES, callback_requested: { type: 'boolean', description: 'True when the caller requests a callback.' } } } },
    ...(options.canTransfer ? [{ function: 'transfer_to_owner', description: 'Try to connect the caller to the owner when the caller explicitly asks for a person.', parameters: { type: 'object', properties: {} } }] : []),
    { function: 'finish_call', description: 'End the call politely only when the caller is finished and does not need anything else.', parameters: { type: 'object', properties: {} } },
  ]
  const greeting = options.greeting || RECEPTIONIST_GREETING(options.business)
  return swml([
    { answer: {} },
    { ai: {
      prompt: { text: receptionistPrompt(options.business, options.canTransfer, options.details, options.callerKnown !== false), temperature: 0.3, max_tokens: 180 },
      voice: options.voice?.trim() || 'elevenlabs.rachel',
      fallback_voice: 'openai.alloy',
      global_data: { call_id: options.id, mode: options.mode },
      params: {
        ai_model: options.model?.trim() || 'gpt-4o-mini',
        static_greeting: greeting,
        static_greeting_no_barge: false,
        hard_stop_time: '8m',
        inactivity_timeout: 120000,
        attention_timeout: 15000,
        enable_end_call: false,
        local_tz: 'America/Los_Angeles',
        app_name: 'trade-fortress-receptionist',
      },
      SWAIG: { defaults: { web_hook_url: toolUrl }, functions },
      post_prompt: { text: 'Return a JSON object only, without markdown. Include only facts the caller explicitly gave: name, job, area, timing, callback_time, callback_phone, callback_requested (true only when requested), urgent (true only for immediate danger or urgent work), and a short factual summary. Use null for unknowns. Do not include private identifiers or a transcript.' },
      post_prompt_url: signalwireUrl(options.origin, 'post', options.id),
    } },
    { switch: { variable: 'ai_result', case: { failed: [{ transfer: { dest: signalwireUrl(options.origin, 'missed', options.id), params: { cause: 'ai_failed', ai_failed: true } } }] }, default: [{ set: { ai_fallback_checked: true } }] } },
    { hangup: {} },
  ])
}

export function postDetails(value: unknown): ReceptionistDetails {
  if (typeof value === 'string') {
    const stripped = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
    try { value = JSON.parse(stripped) } catch { const summary = cleanText(stripped, 1000); return summary ? { summary } : {} }
  }
  return receptionistDetails(value)
}

export function signalwireSmsBody(template: unknown, business: string): string {
  const custom = cleanMultiline(template, 1000)
  if (!custom) return defaultMissedCallSms(business)
  if (/\bstop\b/i.test(custom) && /opt.?out|unsubscribe|reply\s+stop|text\s+stop/i.test(custom)) return custom
  return `${custom.slice(0, 960).trim()} Reply STOP to opt out.`
}

export function smsKeyword(value: unknown): 'stop' | 'start' | 'help' | null {
  if (typeof value !== 'string') return null
  const keyword = value.trim().replace(/[.!]+$/g, '').trim().toUpperCase()
  if (['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'].includes(keyword)) return 'stop'
  if (['START', 'UNSTOP'].includes(keyword)) return 'start'
  if (['HELP', 'INFO'].includes(keyword)) return 'help'
  return null
}

export function smsReply(body: string): Swml { return swml([{ reply: body }]) }

export type SignalWireCredentials = { space: string; project: string; token: string }

export function signalwireCredentials(env: NodeJS.ProcessEnv = process.env): SignalWireCredentials | null {
  const raw = (env.SIGNALWIRE_SPACE_URL || '').trim()
  const project = (env.SIGNALWIRE_PROJECT_ID || '').trim()
  const token = (env.SIGNALWIRE_API_TOKEN || '').trim()
  if (!raw || !project || !token) return null
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) return null
    if (url.hostname !== 'signalwire.com' && !url.hostname.endsWith('.signalwire.com')) return null
    return { space: url.hostname, project, token }
  } catch { return null }
}

export function signalwireMessagingReady(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(signalwireCredentials(env))
}

export async function sendSignalWireSms(from: string, to: string, text: string, credentials = signalwireCredentials(), fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!credentials || !normalizeUsPhone(from) || !normalizeUsPhone(to)) return false
  try {
    const res = await fetcher(`https://${credentials.space}/api/laml/2010-04-01/Accounts/${encodeURIComponent(credentials.project)}/Messages`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.project}:${credentials.token}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ From: from, To: to, Body: text }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) console.error('SignalWire SMS failed:', res.status)
    return res.ok
  } catch (err) {
    console.error('SignalWire SMS failed:', err instanceof Error ? err.message : 'network error')
    return false
  }
}
