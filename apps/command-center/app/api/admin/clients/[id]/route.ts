import { NextRequest, NextResponse } from 'next/server'
import { getAdmin, isAdminSession } from '@/lib/db-admin'
import { deleteAuthUser } from '@/lib/auth'

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!await isAdminSession()) return unauthorized()

  const db = getAdmin()
  if (!db) {
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const { id } = await params

  // Deleting the business removes its leads, numbers, templates and jobs
  // through foreign keys; then the owner's login and sessions go too.
  const { error } = await db.from('clients').delete().eq('id', id)
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  try {
    await deleteAuthUser(id)
  } catch (err) {
    console.error('Login removal failed after client delete:', err)
  }
  return NextResponse.json({ ok: true })
}
