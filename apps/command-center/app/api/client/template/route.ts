import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { cleanMultiline, oneOf } from '@/lib/validation'
import { RECEPTIONIST_MODES } from '@/lib/receptionist'
import { emailConfigured } from '@/lib/email'
import { getAuthUser } from '@/lib/session'
import { requireDb } from '@/lib/db-admin'



export async function GET() {
  const { data: { user }, error: authError } = await getAuthUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const admin = getAdmin()

  const [clientRes, configRes, templateRes] = await Promise.all([
    admin.from('clients').select('*').eq('id', user.id).maybeSingle(),
    admin.from('telephony_config').select('*').eq('client_id', user.id).eq('is_active', true).limit(1).maybeSingle(),
    admin.from('text_templates').select('*').eq('client_id', user.id).maybeSingle(),
  ])

  if (clientRes.data?.status === 'suspended') {
    return NextResponse.json(
      { error: 'This account is suspended. Contact support to restore access.' },
      { status: 403 },
    )
  }

  return NextResponse.json({
    client: clientRes.data ?? null,
    email_ready: emailConfigured(),
    telephony: configRes.data ?? null,
    template: templateRes.data ?? null,
  })
}

export async function PUT(req: NextRequest) {
  const { data: { user }, error: authError } = await getAuthUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }

  const hasSms = Object.prototype.hasOwnProperty.call(body, 'sms_body')
  const hasMode = Object.prototype.hasOwnProperty.call(body, 'receptionist_mode')
  const hasAlerts = Object.prototype.hasOwnProperty.call(body, 'lead_alerts')
  if (hasAlerts && typeof body.lead_alerts !== 'boolean') return NextResponse.json({ error: 'Invalid alert setting.' }, { status: 422 })
  if (!hasSms && !hasMode && !hasAlerts) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })
  const sms_body = cleanMultiline(body.sms_body, 1000)
  if (hasSms && !sms_body) return NextResponse.json({ error: 'Write a message before saving.' }, { status: 422 })
  if (hasSms && !/stop/i.test(sms_body)) {
    return NextResponse.json({ error: 'Include opt-out instructions such as "Reply STOP to opt out." Carriers require it.' }, { status: 422 })
  }
  const mode = hasMode ? oneOf(body.receptionist_mode, RECEPTIONIST_MODES) : null
  if (hasMode && !mode) return NextResponse.json({ error: 'Invalid receptionist mode.' }, { status: 422 })

  const admin = getAdmin()

  const { data: profile } = await admin
    .from('clients')
    .select('status')
    .eq('id', user.id)
    .maybeSingle()

  if (profile?.status === 'suspended') {
    return NextResponse.json(
      { error: 'This account is suspended. Contact support to restore access.' },
      { status: 403 },
    )
  }

  if (mode) {
    const result = await admin.from('telephony_config').update({ receptionist_mode: mode, updated_at: new Date().toISOString() })
      .eq('client_id', user.id).eq('is_active', true).select('id')
    if (result.error) return NextResponse.json({ error: 'Could not save the receptionist setting.' }, { status: 500 })
    if (!result.data?.length) return NextResponse.json({ error: 'No active tracking number is configured for this business.' }, { status: 422 })
  }

  if (hasAlerts) {
    const { error } = await admin.from('clients').update({ lead_alerts: body.lead_alerts }).eq('id', user.id)
    if (error) return NextResponse.json({ error: 'Could not save the alert setting.' }, { status: 500 })
  }

  if (hasSms) {
    const { data: existing } = await admin.from('text_templates').select('id').eq('client_id', user.id).eq('trigger_event', 'no-answer').maybeSingle()
    let error
    if (existing) {
      const result = await admin.from('text_templates').update({ sms_body, updated_at: new Date().toISOString() }).eq('id', existing.id)
      error = result.error
    } else {
      const result = await admin.from('text_templates').insert({ client_id: user.id, trigger_event: 'no-answer', sms_body })
      error = result.error
    }
    if (error) {
      console.error('SMS template save failed:', error.message)
      return NextResponse.json({ error: 'Could not save the template. Please try again.' }, { status: 500 })
    }
  }
  return NextResponse.json({ ok: true })
}

function getAdmin() {
  return requireDb()
}
