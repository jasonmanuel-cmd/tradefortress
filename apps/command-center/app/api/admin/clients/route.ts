import { NextRequest, NextResponse } from 'next/server'
import { getAdmin, isAdminSession } from '@/lib/db-admin'
import { createPasswordUser, deleteAuthUser } from '@/lib/auth'
import { PLAN_KEYS, PLAN_MAP, normalizePlanKey } from '@/lib/plans'
import { cleanText, isEmail, isStrongEnoughPassword, normalizeUsPhone, oneOf } from '@/lib/validation'
import { RECEPTIONIST_MODES } from '@/lib/receptionist'

const CLIENT_STATUSES = ['active', 'suspended', 'trialing'] as const
const PAYMENT_STATUSES = ['paid', 'unpaid', 'overdue'] as const

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

function getAdminClient() {
  return getAdmin()
}

// GET /api/admin/clients — list all clients with lead counts & phone
export async function GET() {
  if (!await isAdminSession()) return unauthorized()

  const db = getAdminClient()
  if (!db) {
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const [clientsRes, leadsRes, configRes] = await Promise.all([
    db.from('clients').select('*').order('created_at', { ascending: false }),
    db.from('lead_logs').select('client_id, id'),
    db.from('telephony_config').select('*').eq('is_active', true),
  ])

  if (clientsRes.error) {
    return NextResponse.json({ error: clientsRes.error.message }, { status: 500 })
  }

  const leadCounts: Record<string, number> = {}
  for (const row of leadsRes.data ?? []) {
    leadCounts[row.client_id] = (leadCounts[row.client_id] ?? 0) + 1
  }

  const configByClient: Record<string, NonNullable<typeof configRes.data>> = {}
  for (const row of configRes.data ?? []) {
    if (!configByClient[row.client_id]) configByClient[row.client_id] = []
    configByClient[row.client_id]!.push(row)
  }

  const clients = (clientsRes.data ?? []).map((c) => ({
    ...c,
    lead_count: leadCounts[c.id] ?? 0,
    telephony: configByClient[c.id] ?? [],
  }))

  return NextResponse.json({ clients })
}

// POST /api/admin/clients — provision a new client business
// PATCH /api/admin/clients — update client (suspend/activate, change plan, mark payment)
export async function PATCH(req: NextRequest) {
  if (!await isAdminSession()) return unauthorized()

  const db = getAdminClient()
  if (!db) {
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }

  const { id, status, plan_tier, monthly_fee, payment_status, ask_questions, receptionist_mode } = body as Record<string, string | undefined>

  if (!id || typeof id !== 'string') {
    return NextResponse.json({ error: 'Client id required' }, { status: 400 })
  }

  // Lives on the phone number, not the client.
  if (ask_questions !== undefined) {
    const setting = oneOf(ask_questions, ['on', 'off'] as const)
    if (!setting) return NextResponse.json({ error: 'Invalid follow-up question setting' }, { status: 422 })
    const { data: numbers, error } = await db
      .from('telephony_config')
      .update({ ask_questions: setting === 'on' })
      .eq('client_id', id)
      .select('id')
    if (error) {
      console.error('Follow-up question setting failed:', error.message)
      return NextResponse.json({ error: 'Could not change the follow-up questions.' }, { status: 500 })
    }
    if (!numbers?.length) return NextResponse.json({ error: 'This client has no phone number yet.' }, { status: 404 })
    return NextResponse.json({ ok: true })
  }

  const updates: Record<string, unknown> = {}
  const mode = receptionist_mode === undefined ? null : oneOf(receptionist_mode, RECEPTIONIST_MODES)
  if (receptionist_mode !== undefined && !mode) return NextResponse.json({ error: 'Invalid receptionist mode.' }, { status: 422 })

  if (status !== undefined) {
    const nextStatus = oneOf(status, CLIENT_STATUSES)
    if (!nextStatus) return NextResponse.json({ error: 'Invalid account status' }, { status: 422 })
    updates.status = nextStatus
  }

  if (plan_tier !== undefined) {
    const nextPlan = oneOf(plan_tier, PLAN_KEYS)
    if (!nextPlan) return NextResponse.json({ error: 'Invalid plan' }, { status: 422 })
    updates.plan_tier = nextPlan
    // Keep the stored fee aligned with the catalogue unless a custom fee is sent.
    if (monthly_fee === undefined) updates.monthly_fee = PLAN_MAP[nextPlan].monthly
  }

  if (monthly_fee !== undefined) {
    const fee = Number.parseFloat(monthly_fee)
    if (!Number.isFinite(fee) || fee < 0 || fee > 100_000) {
      return NextResponse.json({ error: 'Monthly fee must be between 0 and 100000' }, { status: 422 })
    }
    updates.monthly_fee = Math.round(fee * 100) / 100
  }

  if (payment_status !== undefined) {
    const nextPayment = oneOf(payment_status, PAYMENT_STATUSES)
    if (!nextPayment) return NextResponse.json({ error: 'Invalid payment status' }, { status: 422 })
    updates.payment_status = nextPayment
  }

  if (mode) {
    const result = await db.from('telephony_config').update({ receptionist_mode: mode, updated_at: new Date().toISOString() })
      .eq('client_id', id).eq('is_active', true).select('id')
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 })
    if (!result.data?.length) return NextResponse.json({ error: 'Provision an active tracking number before changing receptionist mode.' }, { status: 422 })
  }

  if (Object.keys(updates).length === 0) {
    return mode ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'No fields to update' }, { status: 400 })
  }

  const { data, error } = await db
    .from('clients')
    .update(updates)
    .eq('id', id)
    .select('id, status, plan_tier, monthly_fee, payment_status')
    .maybeSingle()

  if (error) {
    console.error('Client update failed:', error.message)
    return NextResponse.json({ error: 'Could not update the client.' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Client not found' }, { status: 404 })

  return NextResponse.json({ ok: true, client: { ...data, plan_tier: normalizePlanKey(data.plan_tier) } })
}

export async function POST(req: NextRequest) {
  if (!await isAdminSession()) return unauthorized()

  const db = getAdminClient()
  if (!db) {
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const {
    business_name,
    owner_name,
    email,
    password,
    provisioned_phone_number,
    forwarding_phone_number,
    sms_template,
    receptionist_mode,
  } = body as Record<string, string | undefined>

  const mode = receptionist_mode === undefined ? 'off' : oneOf(receptionist_mode, RECEPTIONIST_MODES)
  if (!mode) return NextResponse.json({ error: 'Invalid receptionist mode.' }, { status: 422 })

  const cleanBusinessName = cleanText(business_name, 120)
  const cleanEmail = isEmail(email) ? email.trim().toLowerCase() : ''

  if (!cleanBusinessName || !cleanEmail || !isStrongEnoughPassword(password)) {
    return NextResponse.json(
      { error: 'Business name, a valid email, and a password of at least 10 characters are required.' },
      { status: 422 }
    )
  }

  // Calls are matched on the exact +1 number, so a number typed any other way
  // would be saved but never ring.
  const trackingNumber = provisioned_phone_number ? normalizeUsPhone(provisioned_phone_number) : null
  const forwardingNumber = forwarding_phone_number ? normalizeUsPhone(forwarding_phone_number) : null
  if ((provisioned_phone_number || forwarding_phone_number) &&
      (!trackingNumber || !forwardingNumber || trackingNumber === forwardingNumber)) {
    return NextResponse.json(
      { error: 'Enter two different 10-digit US numbers: the tracking number and the phone it should ring.' },
      { status: 422 }
    )
  }

  if (mode !== 'off' && (!trackingNumber || !forwardingNumber)) {
    return NextResponse.json({ error: 'Provide tracking and forwarding numbers before enabling AI reception.' }, { status: 422 })
  }

  // 1. Create the owner's login
  let userId: string
  try {
    const user = await createPasswordUser({
      email: cleanEmail,
      password: password as string,
      name: owner_name || cleanBusinessName,
    })
    userId = user.id
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not create the login.'
    return NextResponse.json({ error: message }, { status: 400 })
  }

  // 2. Insert client record (id = the login's user id)
  const { data: client, error: clientError } = await db
    .from('clients')
    .insert({
      id: userId,
      business_name: cleanBusinessName,
      owner_name: owner_name ?? null,
      email: cleanEmail,
      status: 'active',
    })
    .select()
    .single()

  if (clientError) {
    // rollback: delete the login
    await deleteAuthUser(userId)
    return NextResponse.json({ error: clientError.message }, { status: 500 })
  }

  // 3. Create telephony config (optional)
  if (trackingNumber && forwardingNumber) {
    const { error: telError } = await db.from('telephony_config').insert({
      client_id: userId,
      provisioned_phone_number: trackingNumber,
      forwarding_phone_number: forwardingNumber,
      ...(mode === 'off' ? {} : { receptionist_mode: mode }),
      is_active: true,
    })

    if (telError) {
      await db.from('clients').delete().eq('id', userId)
      await deleteAuthUser(userId)
      return NextResponse.json({ error: telError.message }, { status: 500 })
    }
  }

  // 4. Create default text template (optional)
  if (sms_template) {
    await db.from('text_templates').insert({
      client_id: userId,
      trigger_event: 'no-answer',
      sms_body: sms_template,
    })
  }

  return NextResponse.json({ client }, { status: 201 })
}
