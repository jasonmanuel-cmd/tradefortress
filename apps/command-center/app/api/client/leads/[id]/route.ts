import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getAuthUser } from '@/lib/session'
import { requireDb } from '@/lib/db-admin'
import { textsForLead } from '@/lib/lead-texts'



export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { data: { user }, error: authError } = await getAuthUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { id } = await params
  const { data: lead, error } = await getAdmin()
    .from('lead_logs')
    .select('*')
    .eq('id', id)
    .eq('client_id', user.id)
    .single()

  if (error || !lead) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  }

  const texts = await textsForLead(getAdmin(), user.id, id)
  return NextResponse.json({ lead: { ...lead, texts } })
}

function getAdmin() {
  return requireDb()
}
