import type { Db } from '@/lib/db-query'
import type { Intake } from '@/lib/intake'
import type { LeadTexts } from '@/lib/types'

type Row = { id: string; lead_id: string; state: Intake }

const summary = ({ state }: Row): LeadTexts => ({
  status: state.status,
  answers: state.answers,
  for_owner: state.forOwner,
  urgent: state.urgent,
})

/** Customer replies by lead id. Empty if texting tables are not set up. */
export async function textsByLead(db: Db, clientId: string): Promise<Record<string, LeadTexts>> {
  const { data, error } = await db.from('text_conversations').select('id, lead_id, state').eq('client_id', clientId)
  if (error) return {}
  return Object.fromEntries((data as Row[]).filter((r) => r.lead_id).map((r) => [r.lead_id, summary(r)]))
}

export async function textsForLead(db: Db, clientId: string, leadId: string): Promise<LeadTexts | null> {
  const { data, error } = await db
    .from('text_conversations')
    .select('id, lead_id, state')
    .eq('client_id', clientId)
    .eq('lead_id', leadId)
    .maybeSingle()
  if (error || !data) return null
  const { data: messages } = await db
    .from('text_messages')
    .select('id, direction, body, sent_ok, created_at')
    .eq('conversation_id', data.id)
    .order('created_at')
  return { ...summary(data as Row), messages: messages ?? [] }
}
