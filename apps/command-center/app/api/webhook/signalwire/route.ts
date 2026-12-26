import { NextRequest, NextResponse, after } from 'next/server'
import { alertOwnerLater } from '@/lib/alert-later'
import { getPool } from '@/lib/db'
import { requireDb } from '@/lib/db-admin'
import { RECEPTIONIST_FALLBACK_GREETING, receptionistMode, type receptionistDetails } from '@/lib/receptionist'
import { callFacts } from '@/lib/owner-alerts'
import { SignalWireReceptionist, postgresSignalWireStore } from '@/lib/signalwire-receptionist'
import { signalwireThread } from '@/lib/signalwire-thread'
import { handleReply } from '@/lib/text-replies'
import {
  SIGNALWIRE_PATH, SIGNALWIRE_STEPS, aiSwml, callFromEvent, callId, goodbyeSwml, hangupSwml, inboundCall, inboundText, missedCause,
  object, ownerLegMissed, postDetails, ringOwnerSwml, sendSignalWireSms, signalwireCredentials, signalwireOrigin, signalwireRequestUrl,
  smsKeyword, smsReply, swml, toolDetails, verifySignalWireSignature, type SignalWireStep,
} from '@/lib/signalwire'
import { cleanText, normalizeUsPhone, oneOf } from '@/lib/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function error(message: string, status: number) { return NextResponse.json({ error: message }, { status }) }
function json(value: unknown) { return NextResponse.json(value) }

function projectMatches(body: Record<string, unknown>): boolean {
  const configured = process.env.SIGNALWIRE_PROJECT_ID?.trim()
  const reported = body.project_id || object(body.call).project_id || object(body.message).project_id
  return !configured || !reported || reported === configured
}

function eventCallMatches(body: Record<string, unknown>, id: string, step: SignalWireStep): boolean {
  if (step === 'tool' || step === 'post') return callFromEvent(body) === id
  if (step === 'missed' || step === 'connected' || step === 'transfer') return callId(object(body.call).call_id) === id
  if (step === 'prompt') return Boolean(callFromEvent(body))
  if (step === 'status') {
    const params = object(body.params)
    if (body.event_type === 'calling.call.state') {
      // This is the owner's leg. Its own id is new to us and the parent is not
      // always sent. The call id in the URL is covered by the signature.
      const parent = callId(object(params.parent).call_id)
      return parent ? parent === id : Boolean(callId(params.call_id))
    }
    return callId(params.call_id) === id
  }
  return false
}

function ai(id: string, options: { business: string; owner: string | null; mode: string; greeting?: string; details?: ReturnType<typeof receptionistDetails>; callerKnown?: boolean }) {
  return aiSwml({ origin: signalwireOrigin(), id, business: options.business, canTransfer: Boolean(options.owner) && options.mode === 'first', mode: options.mode,
    greeting: options.greeting, details: options.details, callerKnown: options.callerKnown, model: process.env.SIGNALWIRE_AI_MODEL, voice: process.env.SIGNALWIRE_AI_VOICE })
}

function ownerPhone(config: { forwarding_phone_number: string }, tracking: string): string | null {
  const owner = normalizeUsPhone(config.forwarding_phone_number)
  return owner && owner !== tracking ? owner : null
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || ''
  if (contentType && !/json|swaig/i.test(contentType)) return error('Unsupported webhook content type.', 415)
  const raw = await req.text()
  if (!raw || raw.length > 512_000) return error('Invalid webhook payload.', 400)
  if (!verifySignalWireSignature(signalwireRequestUrl(signalwireOrigin(), SIGNALWIRE_PATH, req.nextUrl.search), raw, req.headers, process.env.SIGNALWIRE_SIGNING_KEY)) {
    return error('Invalid webhook signature.', 401)
  }
  let body: Record<string, unknown>
  try { body = object(JSON.parse(raw)) } catch { return error('Invalid JSON.', 400) }
  if (!projectMatches(body)) return error('Wrong SignalWire project.', 401)

  const pool = getPool()
  if (!pool) return error('Webhook service not configured.', 503)
  const send = signalwireCredentials() ? sendSignalWireSms : null
  const service = new SignalWireReceptionist(postgresSignalWireStore(pool), send, {
    thread: signalwireThread,
    alert: (call, kind) => alertOwnerLater({ clientId: call.client_id, lead: { eventId: `signalwire:${call.call_id}` }, kind, facts: callFacts(call.details) }),
    later: async (job) => {
      after(() => job().catch((err) => console.error('SignalWire text failed:', err instanceof Error ? err.message : 'unknown error')))
    },
  })
  const stepParam = req.nextUrl.searchParams.get('step')
  const step = stepParam === null ? null : oneOf(stepParam, SIGNALWIRE_STEPS)
  if (stepParam !== null && !step) return error('Unknown webhook step.', 400)
  const queryId = callId(req.nextUrl.searchParams.get('call'))
  if (step && !queryId) return error('Call id required.', 400)
  if (step && queryId && !eventCallMatches(body, queryId, step)) return error('Call id does not match.', 400)

  try {
    // Messaging is separate from calling in SignalWire; this same signed route handles both.
    if (!step && body.message) {
      const message = inboundText(body.message)
      const config = message && await service.config(message.to)
      if (!message || !config) return json(swml())
      const { from } = message
      const keyword = smsKeyword(message.text)
      // The opt-out list is saved first. The owner's copy must not block it.
      const saveForOwner = () => handleReply(requireDb(), message, send).catch((err) =>
        console.error('SignalWire text was not saved:', err instanceof Error ? err.message : 'unknown error'))
      const business = cleanText(config.business_name, 60) || 'this business'
      if (keyword === 'stop') {
        await service.setOptOut(config.client_id, from, true)
        await saveForOwner()
        return json(smsReply(`You opted out of texts from ${business}. No more messages will be sent. Reply START to opt back in.`))
      }
      if (keyword === 'start') {
        await service.setOptOut(config.client_id, from, false)
        await saveForOwner()
        return json(smsReply(`You opted back in to texts from ${business}. Reply STOP to opt out.`))
      }
      if (keyword === 'help') {
        const support = cleanText(process.env.NEXT_PUBLIC_SUPPORT_EMAIL, 120) || 'support@coaibakersfield.com'
        return json(smsReply(`Trade Fortress for ${business}: For help email ${support}. Reply STOP to opt out.`))
      }
      await handleReply(requireDb(), message, send)
      return json(swml())
    }

    if (!step) {
      if (!body.call) return json(swml()) // Dashboard URL validation.
      const inbound = inboundCall(body.call)
      if (!inbound.id || !inbound.to || inbound.direction !== 'inbound') return error('Invalid inbound call.', 400)
      const config = await service.config(inbound.to)
      if (!config) return json(hangupSwml())
      const mode = config.status === 'suspended' ? 'off' : receptionistMode(config.receptionist_mode)
      const call = await service.start({ id: inbound.id, client: config.client_id, tracking: inbound.to, from: inbound.from, mode })
      if (call.client_id !== config.client_id || call.tracking_number !== inbound.to) return error('Call already belongs to another number.', 409)
      const owner = ownerPhone(config, inbound.to)
      if (call.mode === 'first') {
        await service.change(call.call_id, { type: 'ai-start' })
        return json(ai(call.call_id, { business: config.business_name, owner: call.owner_attempted ? null : owner, mode: call.mode, details: call.details, callerKnown: Boolean(normalizeUsPhone(call.caller_phone)) }))
      }
      if (!owner) {
        await service.missed(call.call_id, 'forward_failed')
        if (call.mode === 'after_miss') {
          await service.change(call.call_id, { type: 'ai-start' })
          return json(ai(call.call_id, { business: config.business_name, owner: null, mode: call.mode, greeting: RECEPTIONIST_FALLBACK_GREETING(config.business_name), callerKnown: Boolean(normalizeUsPhone(call.caller_phone)) }))
        }
        return json(goodbyeSwml())
      }
      await service.change(call.call_id, { type: 'owner-attempt' })
      return json(ringOwnerSwml({ origin: signalwireOrigin(), id: call.call_id, owner, tracking: inbound.to, business: config.business_name }))
    }

    const id = queryId!
    const call = await service.get(id)
    if (!call) return error('Unknown call.', 404)

    if (step === 'missed') {
      const rawCause = object(body.params).cause || object(body.vars).connect_failed_reason || object(body.vars).connect_result
      const aiFailed = object(body.params).ai_failed === true || rawCause === 'ai_failed'
      const cause = aiFailed ? 'ai_failed' : missedCause(rawCause)
      const updated = await service.missed(id, cause)
      if (!updated || updated.owner_answered) return json(hangupSwml())
      if (aiFailed) return json(goodbyeSwml())
      if (updated.mode !== 'off') {
        const config = await service.config(updated.tracking_number)
        if (!config) return json(goodbyeSwml())
        await service.change(id, { type: 'ai-start' })
        const greeting = updated.mode === 'first'
          ? "I couldn't reach someone just now. I can still take a message or a callback request. How can I help?"
          : RECEPTIONIST_FALLBACK_GREETING(config.business_name)
        return json(ai(id, { business: config.business_name, owner: null, mode: updated.mode, greeting, details: updated.details, callerKnown: Boolean(normalizeUsPhone(updated.caller_phone)) }))
      }
      return json(goodbyeSwml())
    }

    if (step === 'connected') {
      if (call.missed && !call.owner_answered) {
        const updated = await service.missed(id, call.cause || 'no_answer')
        if (updated?.mode !== 'off') {
          const config = await service.config(call.tracking_number)
          if (config) {
            await service.change(id, { type: 'ai-start' })
            return json(ai(id, { business: config.business_name, owner: null, mode: call.mode, greeting: "I couldn't reach someone just now. I can still take a message or a callback request. How can I help?", details: call.details, callerKnown: Boolean(normalizeUsPhone(call.caller_phone)) }))
          }
        }
        return json(goodbyeSwml())
      }
      await service.change(id, { type: 'owner-answered' })
      return json(hangupSwml())
    }

    if (step === 'transfer') {
      const config = await service.config(call.tracking_number)
      const owner = config && ownerPhone(config, call.tracking_number)
      if (!config || !owner || call.mode !== 'first' || call.owner_answered) return json(goodbyeSwml())
      await service.change(id, { type: 'transfer' })
      return json(ringOwnerSwml({ origin: signalwireOrigin(), id, owner, tracking: call.tracking_number, business: config.business_name }))
    }

    if (step === 'status') {
      const params = object(body.params)
      if (body.event_type === 'calling.call.connect') {
        // 'connected' may only mean a voicemail picked up. Pressing 1 is what counts.
        if (params.connect_state === 'failed') await service.missed(id, missedCause(params.failed_reason))
      } else if (body.event_type === 'calling.call.state' && ownerLegMissed(params)) {
        await service.missed(id, missedCause(params.end_reason))
      }
      return json({ ok: true })
    }

    if (step === 'prompt') {
      const result = object(object(body.params).result)
      if (body.event_type === 'calling.call.collect') {
        if (result.type === 'digit' && object(result.params).digits === '1') await service.change(id, { type: 'owner-answered', confirmed: true })
        else if (result.type === 'no_input' || result.type === 'no_match' || result.type === 'error' || result.type === 'digit') {
          await service.missed(id, result.type === 'no_input' ? 'voicemail' : 'decline')
        }
      }
      return json({ ok: true })
    }

    if (step === 'post') {
      if (body.action === 'fetch_conversation') return json({ conversation_summary: '' })
      if (body.action && body.action !== 'post_conversation') return json({ ok: true })
      await service.finished(id, postDetails(body.post_prompt_data))
      return json({ ok: true })
    }

    if (step === 'tool') {
      const name = body.function
      if (name === 'save_lead' || name === 'request_callback') {
        const details = toolDetails(body.argument)
        if (name === 'request_callback') details.callback_requested = true
        await service.change(id, { type: 'ai-details', details })
        return json({ response: Object.keys(details).length ? 'The details were saved for the owner. Do not claim a text was sent.' : 'No useful details were provided yet. Ask one short question.' })
      }
      if (name === 'finish_call') {
        await service.finished(id, {})
        return json({ response: 'Thank the caller and say goodbye politely.', action: { hangup: true }, post_process: true })
      }
      if (name === 'transfer_to_owner') {
        const config = await service.config(call.tracking_number)
        const owner = config && ownerPhone(config, call.tracking_number)
        if (!config || !owner || call.mode !== 'first' || call.owner_attempted || call.owner_answered) {
          return json({ response: 'A person is not available. Offer to save a callback request instead.' })
        }
        await service.change(id, { type: 'transfer' })
        const destination = ringOwnerSwml({ origin: signalwireOrigin(), id, owner, tracking: call.tracking_number, business: config.business_name })
        return json({ response: 'Tell the caller you are trying to reach someone and ask them to hold.', action: { SWML: destination, transfer: true }, post_process: true })
      }
      return json({ response: 'That action is not available.' })
    }

    return json({ ok: true })
  } catch (err) {
    console.error('SignalWire webhook error:', err instanceof Error ? err.message : 'unknown error')
    // Someone is on the line. They get a proper ending, not silence.
    if (!step && body.call || step === 'missed' || step === 'connected' || step === 'transfer') return json(goodbyeSwml())
    return error('Internal error.', 500)
  }
}
