import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/db-admin'
import { getAuthUser } from '@/lib/session'

export async function GET() {
  const { data: { user }, error: authError } = await getAuthUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const admin = getAdmin()
  if (!admin) {
    return NextResponse.json({ error: 'Server config error' }, { status: 500 })
  }

  const { data: client } = await admin
    .from('clients')
    .select('id, role, business_name, email, plan_tier, monthly_fee, payment_status, status, created_at')
    .eq('id', user.id)
    .maybeSingle()

  if (!client) {
    return NextResponse.json({ role: 'client', client: null })
  }

  return NextResponse.json({
    role: client.role,
    client,
  })
}
