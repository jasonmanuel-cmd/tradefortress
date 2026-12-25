import { REPEAT_TEXT_WINDOW_HOURS } from './missed-call.ts'
import { aiAnsweredSms, signalwireSmsBody } from './signalwire.ts'
import { callAlert, type AlertKind } from './owner-alerts.ts'
import { hasReceptionistDetails, mergeReceptionistDetails, receptionistDetails, receptionistMode, type ReceptionistDetails, type ReceptionistMode } from './receptionist.ts'
import { normalizeUsPhone } from './validation.ts'

export type SignalWireConfig = {
  client_id: string; forwarding_phone_number: string; receptionist_mode: ReceptionistMode; business_name: string; status: string | null;
}

export type CallState = {
  call_id: string; client_id: string; tracking_number: string; caller_phone: string; mode: ReceptionistMode;
  owner_attempted: boolean; owner_answered: boolean; transfer_requested: boolean; ai_started: boolean; ai_finished: boolean;
  missed: boolean; cause: string | null; details: ReceptionistDetails; sms_status: string; sms_claimed_at: string | null;
}

export type CallPatch = Partial<Pick<CallState, 'owner_attempted' | 'owner_answered' | 'transfer_requested' | 'ai_started' | 'ai_finished' | 'missed' | 'cause' | 'details'>>
export type CallChange = (call: CallState) => CallPatch
export type SmsClaim = 'send' | 'sent' | 'sending' | 'answered' | 'not_missed' | 'suspended' | 'no_number' | 'opted_out' | 'not_configured' | 'recent' | 'limit' | 'failed'
export type SmsStatus = 'sending' | 'sent' | 'failed' | 'skipped_answered' | 'skipped_suspended' | 'skipped_no_number' | 'skipped_opted_out' | 'skipped_recent' | 'skipped_limit' | 'not_configured'

export type SignalWireStore = {
  config(tracking: string): Promise<SignalWireConfig | null>
  start(call: { id: string; client: string; tracking: string; from: string; mode: ReceptionistMode }): Promise<CallState>
  get(id: string): Promise<CallState | null>
  change(id: string, change: CallChange): Promise<CallState | null>
  lead(call: CallState): Promise<void>
  template(client: string): Promise<{ body: string | null; business: string }>
  claimSms(call: CallState, ready: boolean): Promise<SmsClaim>
  setSms(id: string, status: 'sent' | 'failed'): Promise<void>
  setOptOut(client: string, phone: string, optedOut: boolean): Promise<void>
}

/**
 * Ties the outgoing text to the lead's conversation. May swap in the first
 * follow-up question, and records the text once it has gone out.
 */
export type TextThread = (call: CallState, text: string, business: string) => Promise<{ text: string; sent(ok: boolean): Promise<void> }>

/** Texting can take seconds. The caller on the line must not wait for it. */
export type RunLater = (job: () => Promise<unknown>) => Promise<void>

/** A send still unfinished after this long died with its server. */
const STUCK_SEND = "interval '2 minutes'"

export type CallAction =
  | { type: 'owner-attempt' }
  | { type: 'owner-answered'; confirmed?: boolean }
  | { type: 'missed'; cause: string }
  | { type: 'ai-start' }
  | { type: 'ai-details'; details: ReceptionistDetails }
  | { type: 'ai-finish'; details: ReceptionistDetails }
  | { type: 'transfer' }

export function transitionCall(call: CallState, action: CallAction): CallPatch {
  switch (action.type) {
    case 'owner-attempt': return call.owner_attempted ? {} : { owner_attempted: true }
    case 'owner-answered': return call.owner_answered || (call.missed && !action.confirmed) ? {} : { owner_answered: true }
    case 'missed': {
      if (call.owner_answered) return {}
      const patch: CallPatch = call.missed ? {} : { missed: true }
      if (!call.cause || (call.cause === 'no_answer' && action.cause !== 'no_answer')) patch.cause = action.cause
      return patch
    }
    case 'ai-start': return call.ai_started ? {} : { ai_started: true }
    case 'ai-details': return { details: mergeReceptionistDetails(call.details, action.details) }
    case 'ai-finish': {
      const patch: CallPatch = { ai_finished: true, details: mergeReceptionistDetails(call.details, action.details) }
      if (call.mode === 'first' && !call.owner_attempted && !call.transfer_requested && !call.owner_answered && !call.missed) {
        patch.missed = true
        patch.cause = 'ai_unanswered'
      }
      return patch
    }
    case 'transfer': return { transfer_requested: true, owner_attempted: true }
  }
}

export function leadStatus(call: CallState): string {
  if (call.owner_answered) return 'owner_answered'
  if (call.missed) return call.cause || 'no_answer'
  if (call.ai_started) return 'ai_handled'
  return 'pending'
}

export function shouldCreateLead(call: CallState): boolean {
  return call.missed || hasReceptionistDetails(call.details) || call.ai_started && call.owner_answered
}

export class SignalWireReceptionist {
  private readonly store: SignalWireStore
  private readonly send: ((from: string, to: string, text: string) => Promise<boolean>) | null
  private readonly later: RunLater
  private readonly thread: TextThread | null
  private readonly alert: ((call: CallState, kind: AlertKind) => void) | null
  constructor(
    store: SignalWireStore,
    send: ((from: string, to: string, text: string) => Promise<boolean>) | null,
    options: { later?: RunLater; thread?: TextThread; alert?: (call: CallState, kind: AlertKind) => void } = {},
  ) {
    this.store = store
    this.send = send
    this.later = options.later ?? (async (job) => { await job() })
    this.thread = options.thread ?? null
    this.alert = options.alert ?? null
  }

  config(tracking: string) { return this.store.config(tracking) }
  get(id: string) { return this.store.get(id) }
  start(call: { id: string; client: string; tracking: string; from: string; mode: ReceptionistMode }) { return this.store.start(call) }

  async change(id: string, action: CallAction): Promise<CallState | null> {
    const call = await this.store.change(id, (current) => transitionCall(current, action))
    if (call && shouldCreateLead(call)) {
      await this.store.lead(call)
      // Can fire again for the same lead. The alert itself is sent once.
      const kind = callAlert(call)
      if (kind) this.alert?.(call, kind)
    }
    return call
  }

  async missed(id: string, cause: string): Promise<CallState | null> {
    const call = await this.change(id, { type: 'missed', cause })
    if (call) await this.later(() => this.text(call))
    return call
  }

  async finished(id: string, details: ReceptionistDetails): Promise<CallState | null> {
    const call = await this.change(id, { type: 'ai-finish', details })
    if (call) await this.later(() => this.text(call))
    return call
  }

  async text(call: CallState): Promise<SmsClaim> {
    if (!call.missed || call.owner_answered) return call.owner_answered ? 'answered' : 'not_missed'
    const claim = await this.store.claimSms(call, Boolean(this.send))
    if (claim !== 'send' || !this.send) return claim
    let sent = false
    try {
      const template = await this.store.template(call.client_id)
      // The AI took this call from start to finish, so it was not missed.
      const body = call.cause === 'ai_unanswered' ? aiAnsweredSms(template.business) : signalwireSmsBody(template.body, template.business)
      const thread = await this.thread?.(call, body, template.business).catch((err) => {
        console.error('Text conversation was not saved:', err instanceof Error ? err.message : 'unknown error')
        return null
      })
      sent = await this.send(call.tracking_number, call.caller_phone, thread?.text ?? body)
      await thread?.sent(sent).catch((err) => console.error('Text was not saved:', err instanceof Error ? err.message : 'unknown error'))
    } catch (err) {
      console.error('SignalWire missed-call text failed:', err instanceof Error ? err.message : 'unknown error')
    }
    await this.store.setSms(call.call_id, sent ? 'sent' : 'failed')
    return sent ? 'sent' : 'failed'
  }

  setOptOut(client: string, phone: string, optedOut: boolean) { return this.store.setOptOut(client, phone, optedOut) }
}

export type SqlClient = { query(text: string, values?: unknown[]): Promise<{ rows: any[] }>; release(): void }
export type SqlPool = { query(text: string, values?: unknown[]): Promise<{ rows: any[] }>; connect(): Promise<SqlClient> }

function rowCall(row: Record<string, any>): CallState {
  return {
    call_id: row.call_id, client_id: row.client_id, tracking_number: row.tracking_number, caller_phone: row.caller_phone,
    mode: receptionistMode(row.mode), owner_attempted: Boolean(row.owner_attempted), owner_answered: Boolean(row.owner_answered),
    transfer_requested: Boolean(row.transfer_requested), ai_started: Boolean(row.ai_started), ai_finished: Boolean(row.ai_finished),
    missed: Boolean(row.missed), cause: row.cause ?? null, details: receptionistDetails(row.details), sms_status: row.sms_status ?? 'pending',
    sms_claimed_at: row.sms_claimed_at ?? null,
  }
}

const SMS_STATUS: Partial<Record<SmsClaim, SmsStatus>> = {
  answered: 'skipped_answered', suspended: 'skipped_suspended', no_number: 'skipped_no_number', opted_out: 'skipped_opted_out',
  not_configured: 'not_configured', recent: 'skipped_recent', limit: 'skipped_limit',
}

async function transaction<T>(pool: SqlPool, action: (client: SqlClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await action(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally { client.release() }
}

async function setLeadSms(client: Pick<SqlClient, 'query'>, call: CallState, status: SmsStatus) {
  await client.query('UPDATE lead_logs SET sms_sent_status=$2, updated_at=now() WHERE telnyx_event_id=$1', [`signalwire:${call.call_id}`, status])
}

export function postgresSignalWireStore(pool: SqlPool): SignalWireStore {
  return {
    async config(tracking) {
      const { rows } = await pool.query(`
        SELECT t.client_id, t.forwarding_phone_number, t.receptionist_mode, c.business_name, c.status
        FROM telephony_config t JOIN clients c ON c.id=t.client_id
        WHERE t.provisioned_phone_number=$1 AND t.is_active=true LIMIT 1`, [tracking])
      if (!rows[0]) return null
      return { ...rows[0], receptionist_mode: receptionistMode(rows[0].receptionist_mode) } as SignalWireConfig
    },
    async start(call) {
      const { rows } = await pool.query(`
        INSERT INTO receptionist_calls(call_id, client_id, tracking_number, caller_phone, mode)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (call_id) DO UPDATE SET call_id=EXCLUDED.call_id RETURNING *`,
      [call.id, call.client, call.tracking, call.from, call.mode])
      return rowCall(rows[0])
    },
    async get(id) {
      const { rows } = await pool.query('SELECT * FROM receptionist_calls WHERE call_id=$1', [id])
      return rows[0] ? rowCall(rows[0]) : null
    },
    async change(id, change) {
      return transaction(pool, async (client) => {
        const { rows } = await client.query('SELECT * FROM receptionist_calls WHERE call_id=$1 FOR UPDATE', [id])
        if (!rows[0]) return null
        const current = rowCall(rows[0])
        const patch = change(current)
        if (!Object.keys(patch).length) return current
        const updated = await client.query(`
          UPDATE receptionist_calls SET
            owner_attempted=COALESCE($2,owner_attempted), owner_answered=COALESCE($3,owner_answered),
            transfer_requested=COALESCE($4,transfer_requested), ai_started=COALESCE($5,ai_started),
            ai_finished=COALESCE($6,ai_finished), missed=COALESCE($7,missed), cause=COALESCE($8,cause),
            details=details || COALESCE($9::jsonb,'{}'::jsonb), updated_at=now()
          WHERE call_id=$1 RETURNING *`, [id, patch.owner_attempted ?? null, patch.owner_answered ?? null, patch.transfer_requested ?? null,
          patch.ai_started ?? null, patch.ai_finished ?? null, patch.missed ?? null, patch.cause ?? null, patch.details ? JSON.stringify(patch.details) : null])
        return rowCall(updated.rows[0])
      })
    },
    async lead(call) {
      const details = call.details
      await pool.query(`
        INSERT INTO lead_logs(client_id,customer_phone,call_status,sms_sent_status,status,timestamp,telnyx_event_id,contact_name,ai_handled,ai_details)
        VALUES ($1,$2,$3::text,CASE WHEN $3::text='owner_answered' THEN 'skipped_answered' ELSE 'pending' END,'new',now(),$4,$5,$6,$7::jsonb)
        ON CONFLICT (telnyx_event_id) WHERE telnyx_event_id IS NOT NULL DO UPDATE SET
          call_status=CASE WHEN EXCLUDED.call_status='ai_handled' AND lead_logs.call_status NOT IN ('ai_handled','pending') THEN lead_logs.call_status ELSE EXCLUDED.call_status END,
          sms_sent_status=CASE WHEN EXCLUDED.call_status='owner_answered' AND lead_logs.sms_sent_status='pending' THEN 'skipped_answered' ELSE lead_logs.sms_sent_status END,
          ai_handled=COALESCE(lead_logs.ai_handled,false) OR EXCLUDED.ai_handled,
          ai_details=COALESCE(lead_logs.ai_details,'{}'::jsonb) || EXCLUDED.ai_details,
          contact_name=CASE WHEN lead_logs.contact_name IS NULL OR lead_logs.contact_name=(lead_logs.ai_details->>'name') THEN COALESCE(EXCLUDED.contact_name,lead_logs.contact_name) ELSE lead_logs.contact_name END,
          updated_at=now()`, [call.client_id, call.caller_phone, leadStatus(call), `signalwire:${call.call_id}`, details.name || null, call.ai_started, JSON.stringify(details)])
    },
    async template(client) {
      const { rows } = await pool.query(`
        SELECT c.business_name, t.sms_body FROM clients c LEFT JOIN text_templates t ON t.client_id=c.id AND t.trigger_event='no-answer'
        WHERE c.id=$1 LIMIT 1`, [client])
      if (!rows[0]) throw new Error('Business not found')
      return { business: rows[0].business_name, body: rows[0].sms_body || null }
    },
    async claimSms(call, ready) {
      return transaction(pool, async (client) => {
        const { rows } = await client.query(`SELECT *, sms_claimed_at < now() - ${STUCK_SEND} AS stuck FROM receptionist_calls WHERE call_id=$1 FOR UPDATE`, [call.call_id])
        if (!rows[0]) return 'not_missed'
        const current = rowCall(rows[0])
        if (current.owner_answered) return 'answered'
        if (!current.missed) return 'not_missed'
        if (current.sms_status === 'sent') return 'sent'
        const stuck = current.sms_status === 'sending' && rows[0].stuck === true
        if (current.sms_status === 'sending' && !stuck) return 'sending'
        if (current.sms_status === 'failed') return 'failed'
        if (current.sms_status === 'skipped_recent') return 'recent'
        if (current.sms_status === 'skipped_limit') return 'limit'
        if (current.sms_status === 'skipped_opted_out') return 'opted_out'
        if (current.sms_status === 'skipped_suspended') return 'suspended'
        if (current.sms_status === 'skipped_no_number') return 'no_number'
        if (current.sms_status === 'not_configured') return 'not_configured'
        if (current.sms_status !== 'pending' && !stuck) return 'not_missed'
        const set = async (status: SmsStatus) => {
          await client.query('UPDATE receptionist_calls SET sms_status=$2, updated_at=now() WHERE call_id=$1', [current.call_id, status])
          await setLeadSms(client, current, status)
        }
        const finish = async (claim: SmsClaim) => { const status = SMS_STATUS[claim]; if (status) await set(status); return claim }
        const account = await client.query('SELECT status FROM clients WHERE id=$1', [current.client_id])
        if (account.rows[0]?.status === 'suspended') return finish('suspended')
        if (!normalizeUsPhone(current.caller_phone)) return finish('no_number')
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`sms:${current.client_id}:${current.caller_phone}`])
        const optOut = await client.query('SELECT 1 FROM sms_opt_outs WHERE client_id=$1 AND phone=$2', [current.client_id, current.caller_phone])
        if (optOut.rows.length) return finish('opted_out')
        // A STOP sent while this number was with another carrier still counts.
        const thread = await client.query(`
          SELECT state->>'status' AS status FROM text_conversations
          WHERE tracking_number=$1 AND customer_phone=$2 ORDER BY created_at DESC LIMIT 1`, [current.tracking_number, current.caller_phone])
        if (thread.rows[0]?.status === 'stopped') return finish('opted_out')
        if (!ready) return finish('not_configured')
        const { rows: counts } = await client.query(`
          SELECT COUNT(*) FILTER (WHERE timestamp >= now() - ($3 * interval '1 hour')
                   AND (sms_sent_status='sent' OR sms_sent_status='sending' AND updated_at >= now() - ${STUCK_SEND})) AS recent,
                 COUNT(*) FILTER (WHERE sms_sent_status='sent' AND timestamp >= now() - interval '30 days') AS monthly
          FROM lead_logs WHERE client_id=$1 AND customer_phone=$2 AND telnyx_event_id IS DISTINCT FROM $4`,
        [current.client_id, current.caller_phone, REPEAT_TEXT_WINDOW_HOURS, `signalwire:${current.call_id}`])
        if (Number(counts[0]?.recent || 0) > 0) return finish('recent')
        if (Number(counts[0]?.monthly || 0) >= 4) return finish('limit')
        await client.query('UPDATE receptionist_calls SET sms_status=$2, sms_claimed_at=now(), updated_at=now() WHERE call_id=$1', [current.call_id, 'sending'])
        await setLeadSms(client, current, 'sending')
        return 'send'
      })
    },
    async setSms(id, status) {
      await transaction(pool, async (client) => {
        const { rows } = await client.query('SELECT * FROM receptionist_calls WHERE call_id=$1 FOR UPDATE', [id])
        if (!rows[0]) return
        const call = rowCall(rows[0])
        if (call.sms_status !== 'sending') return
        await client.query('UPDATE receptionist_calls SET sms_status=$2, updated_at=now() WHERE call_id=$1', [id, status])
        await setLeadSms(client, call, status)
      })
    },
    async setOptOut(client, phone, optedOut) {
      await transaction(pool, async (db) => {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`sms:${client}:${phone}`])
        if (optedOut) await db.query('INSERT INTO sms_opt_outs(client_id,phone) VALUES ($1,$2) ON CONFLICT DO NOTHING', [client, phone])
        else await db.query('DELETE FROM sms_opt_outs WHERE client_id=$1 AND phone=$2', [client, phone])
      })
    },
  }
}
