import type { Db } from '@/lib/db-query'
import { alertOwnerLater } from '@/lib/alert-later'
import { answerIntake, carrierKeyword, quietIntake, startIntake, type Intake } from '@/lib/intake'
import { findNumber, recordLead, type SendSms } from '@/lib/missed-call-lead'
import type { IncomingText } from '@/lib/missed-call'
import { textAlert, textFacts } from '@/lib/owner-alerts'
import { normalizeUsPhone } from '@/lib/validation'

// What happens when a customer texts back, whichever carrier delivered it.
// Every reply is saved for the owner. We only answer when the owner's number
// has follow-up questions turned on and the owner has not taken over.

/** After this long, a new text is a new inquiry. */
const SAME_CONVERSATION_DAYS = 7
/** Nobody can fill the database by texting all night. */
const MAX_SAVED_TEXTS = 100

type Conversation = { id: string; lead_id: string | null; state: Intake; version: number; updated_at: string | Date }

/** Off when the setting, or the 0002 migration, is missing. */
export async function questionsOn(db: Db, trackingNumber: string): Promise<boolean> {
  const { data, error } = await db
    .from('telephony_config')
    .select('ask_questions')
    .eq('provisioned_phone_number', trackingNumber)
    .maybeSingle()
  return !error && data?.ask_questions === true
}

export async function latestConversation(db: Db, trackingNumber: string, customer: string): Promise<Conversation | null> {
  const { data, error } = await db
    .from('text_conversations')
    .select('id, lead_id, state, version, updated_at')
    .eq('tracking_number', trackingNumber)
    .eq('customer_phone', customer)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as Conversation | null
}

type NewConversation = {
  client_id: string
  lead_id: string | null
  tracking_number: string
  customer_phone: string
  state: Intake
}

export async function openConversation(db: Db, row: NewConversation): Promise<Conversation> {
  const { data, error } = await db
    .from('text_conversations')
    .insert(row)
    .select('id, lead_id, state, version, updated_at')
    .single()
  if (error) throw new Error(error.message)
  return data as Conversation
}

export async function saveText(
  db: Db,
  row: { conversation_id: string; direction: 'in' | 'out'; body: string; carrier_id?: string; sent_ok?: boolean },
): Promise<{ duplicate: boolean }> {
  const { error } = await db.from('text_messages').insert(row)
  if (error?.code === '23505') return { duplicate: true }
  if (error) throw new Error(error.message)
  return { duplicate: false }
}

/** Handles one customer text. Returns what happened. */
export async function handleReply(db: Db, message: IncomingText, sendSms: SendSms | null): Promise<string> {
  const config = await findNumber(db, message.to)
  if (!config) {
    console.error('Text to an unassigned tracking number:', message.to)
    return 'unassigned-number'
  }
  const customer = normalizeUsPhone(message.from)
  if (!customer) return 'not-a-customer'
  const clientId = config.client_id
  const { data: client } = await db.from('clients').select('status, business_name').eq('id', clientId).maybeSingle()

  let conversation = await latestConversation(db, message.to, customer)
  const age = conversation ? Date.now() - new Date(conversation.updated_at).getTime() : Infinity
  const stale = age > SAME_CONVERSATION_DAYS * 86_400_000 && conversation?.state.status !== 'stopped'
  if (!conversation || stale) {
    const keyword = carrierKeyword(message.text)
    if (keyword === 'help' || keyword === 'start') return 'handled-by-carrier'
    let leadId: string | null = null
    if (keyword !== 'stop') {
      // Texted without calling first. The owner still needs to see it.
      const lead = await recordLead(db, {
        client_id: clientId,
        customer_phone: customer,
        call_status: 'text',
        sms_sent_status: 'not_needed',
        status: 'new',
        timestamp: new Date().toISOString(),
        telnyx_event_id: `text:${message.id}`.slice(0, 128),
      })
      if (lead.duplicate) return 'duplicate'
      leadId = lead.id
    }
    conversation = await openConversation(db, {
      client_id: clientId,
      lead_id: leadId,
      tracking_number: message.to,
      customer_phone: customer,
      state: quietIntake(startIntake(client?.business_name ?? '').state),
    })
  }

  const { count } = await db
    .from('text_messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversation.id)
  const full = (count ?? 0) >= MAX_SAVED_TEXTS
  // STOP must work no matter how much was sent before it.
  if (full && carrierKeyword(message.text) !== 'stop') return 'conversation-full'
  if (!full) {
    const saved = await saveText(db, {
      conversation_id: conversation.id,
      direction: 'in',
      body: message.text.slice(0, 2000),
      carrier_id: message.id,
    })
    if (saved.duplicate) return 'duplicate'
  }

  // Once the owner moves the lead along, they are handling it.
  let ownerHasIt = true
  if (conversation.lead_id) {
    const { data: lead } = await db.from('lead_logs').select('status').eq('id', conversation.lead_id).maybeSingle()
    ownerHasIt = lead?.status !== 'new'
  }
  const mayAnswer = Boolean(sendSms) && !ownerHasIt && client?.status !== 'suspended' && (await questionsOn(db, message.to))

  // Two texts can arrive at once. Each takes its turn, so no answer is lost.
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = mayAnswer ? conversation.state : quietIntake(conversation.state)
    const { state, reply } = answerIntake(before, message.text)
    const { data: updated, error } = await db
      .from('text_conversations')
      .update({ state, version: conversation.version + 1, updated_at: new Date().toISOString() })
      .eq('id', conversation.id)
      .eq('version', conversation.version)
      .select('id')
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (updated) {
      const kind = textAlert(before, state)
      if (kind && conversation.lead_id) {
        alertOwnerLater({ clientId, lead: { id: conversation.lead_id }, kind, facts: textFacts(state) })
      }
      if (!reply || !mayAnswer || !sendSms) return state.status === 'stopped' ? 'opted-out' : 'saved'
      const sent = await sendSms(message.to, customer, reply)
      await saveText(db, { conversation_id: conversation.id, direction: 'out', body: reply, sent_ok: sent })
      return sent ? 'answered' : 'sms-failed'
    }
    const { data: fresh, error: reloadError } = await db
      .from('text_conversations')
      .select('id, lead_id, state, version, updated_at')
      .eq('id', conversation.id)
      .single()
    if (reloadError) throw new Error(reloadError.message)
    conversation = fresh as Conversation
  }
  throw new Error('Conversation stayed busy.')
}
