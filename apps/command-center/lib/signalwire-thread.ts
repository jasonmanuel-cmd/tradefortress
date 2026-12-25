import { requireDb } from '@/lib/db-admin'
import { quietIntake, startIntake } from '@/lib/intake'
import type { TextThread } from '@/lib/signalwire-receptionist'
import { openConversation, questionsOn, saveText } from '@/lib/text-replies'

/** Opens the lead's conversation before the text goes out, so an instant reply finds it. */
export const signalwireThread: TextThread = async (call, text, business) => {
  const db = requireDb()
  // Nobody should be asked by text what the AI already asked on the phone.
  const asking = call.mode === 'off' && (await questionsOn(db, call.tracking_number))
  const intake = startIntake(business)
  const body = asking ? intake.reply : text
  const { data: lead, error } = await db.from('lead_logs').select('id').eq('telnyx_event_id', `signalwire:${call.call_id}`).maybeSingle()
  if (error) throw new Error(error.message)
  const conversation = await openConversation(db, {
    client_id: call.client_id,
    lead_id: lead?.id ?? null,
    tracking_number: call.tracking_number,
    customer_phone: call.caller_phone,
    state: asking ? intake.state : quietIntake(intake.state),
  })
  return {
    text: body,
    async sent(ok) {
      await saveText(db, { conversation_id: conversation.id, direction: 'out', body, sent_ok: ok })
    },
  }
}
