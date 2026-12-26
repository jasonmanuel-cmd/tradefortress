import type { ReceptionistDetails, ReceptionistMode } from './receptionist'

// Shared row types for the command center.

export type Lead = {
  id: string
  user_id: string
  phone_number: string
  contact_name: string | null
  service_needed: string | null
  city: string | null
  urgency_level: 'normal' | 'urgent'
  status: 'new' | 'called_back' | 'quoted' | 'booked' | 'lost'
  notes: string | null
  source: string | null
  created_at: string
  updated_at: string
  called_back_at: string | null
}

export type ConversationMessage = {
  id: string
  user_id: string
  lead_id: string | null
  phone_number: string
  role: 'assistant' | 'caller'
  content: string
  sent_at: string
}

export type CallEvent = {
  id: string
  user_id: string
  phone_number: string
  contact_name: string | null
  call_type: string | null
  reply_sent: boolean | null
  ai_handled: boolean | null
  occurred_at: string
}

// ---- Multi-Tenant CRM Types ----

export type Client = {
  id: string
  business_name: string
  owner_name: string | null
  email: string
  created_at: string
  status: 'active' | 'suspended' | 'trialing'
}

export type TelephonyConfig = {
  id: string
  client_id: string
  provisioned_phone_number: string
  forwarding_phone_number: string
  carrier_sid: string | null
  receptionist_mode?: ReceptionistMode
  is_active: boolean
  updated_at: string
}

export type TextTemplate = {
  id: string
  client_id: string
  trigger_event: 'no-answer' | 'busy' | 'failed'
  sms_body: string
  updated_at: string
}

export type LeadTexts = {
  status: 'asking' | 'done' | 'stopped'
  answers: { job?: string; area?: string; when?: string; contact?: string }
  for_owner: string[]
  urgent: boolean
  messages?: { id: string; direction: 'in' | 'out'; body: string; sent_ok: boolean; created_at: string }[]
}

export type LeadLog = {
  id: string
  client_id: string
  customer_phone: string
  call_status: string
  sms_sent_status: string
  ai_handled?: boolean
  ai_details?: ReceptionistDetails
  status: 'new' | 'called_back' | 'quoted' | 'booked' | 'lost'
  contact_name: string | null
  notes: string | null
  called_back_at: string | null
  timestamp: string
  updated_at: string | null
  texts?: LeadTexts | null
  alerts?: { kind: 'urgent' | 'ready'; status: string; created_at: string }[]
}
