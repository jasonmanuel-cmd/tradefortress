/**
 * A small query builder that keeps the call shape the app already uses
 * (`db.from('clients').select('id').eq('email', x).maybeSingle()`), but runs
 * plain parameterised SQL on Postgres instead of calling Supabase's API.
 *
 * Only what the app uses is supported: select / insert / update / delete,
 * eq / neq / gt / gte / lt / lte / ilike filters, order, limit, single,
 * maybeSingle, exact counts and one-level embeds for the foreign keys listed
 * in EMBED_FOREIGN_KEYS. Every table and column name is checked against a
 * strict pattern, and every value is a bound parameter.
 */

export type DbError = { message: string; code?: string; details?: string }
export type DbResult<T = any> = { data: T; error: DbError | null; count: number | null }
export type Executor = (text: string, values: unknown[]) => Promise<{ rows: any[] }>

// embedded table -> foreign key column on the table being selected
const EMBED_FOREIGN_KEYS: Record<string, string> = {
  clients: 'client_id',
  trade_customers: 'customer_id',
  trade_jobs: 'job_id',
}

const IDENT = /^[a-z_][a-z0-9_]*$/

export function ident(name: string): string {
  const trimmed = name.trim()
  if (!IDENT.test(trimmed)) throw new Error(`Invalid identifier: ${name}`)
  return `"${trimmed}"`
}

type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'ilike'
const OPS: Record<FilterOp, string> = {
  eq: '=',
  neq: '<>',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  ilike: 'ILIKE',
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const ch of input) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

/** Turns a Supabase-style column list into a SQL select list for alias t. */
export function buildSelectList(columns: string): string {
  const items = splitTopLevel(columns || '*')
  if (items.length === 0) return 't.*'
  return items
    .map((item) => {
      if (item === '*') return 't.*'
      const embed = item.match(/^([a-z_][a-z0-9_]*)\s*\(([^()]*)\)$/)
      if (embed) {
        const table = embed[1]
        const fk = EMBED_FOREIGN_KEYS[table]
        if (!fk) throw new Error(`Unsupported embed: ${table}`)
        const cols = embed[2].split(',').map((c) => c.trim()).filter(Boolean)
        const pairs = cols.map((c) => `'${c.replace(/'/g, '')}', r.${ident(c)}`)
        // validate names even though they are only used inside quotes above
        cols.forEach((c) => ident(c))
        return `(SELECT json_build_object(${pairs.join(', ')}) FROM ${ident(table)} r WHERE r.id = t.${ident(fk)}) AS ${ident(table)}`
      }
      return `t.${ident(item)}`
    })
    .join(', ')
}

function returningList(columns: string | null) {
  if (columns === null) return ''
  const list = splitTopLevel(columns || '*')
    .map((c) => (c === '*' ? '*' : ident(c)))
    .join(', ')
  return ` RETURNING ${list}`
}

export type BuiltQuery = { text: string; values: unknown[]; kind: 'rows' | 'count' }

export class QueryBuilder<T = any[]> implements PromiseLike<DbResult<T>> {
  private action: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private columns = '*'
  private countExact = false
  private headOnly = false
  private filters: { op: FilterOp; column: string; value: unknown }[] = []
  private orders: { column: string; ascending: boolean }[] = []
  private limitCount: number | null = null
  private payload: Record<string, unknown> | Record<string, unknown>[] | null = null
  private returning: string | null = null
  private singleMode: null | 'single' | 'maybe' = null

  private readonly table: string
  private readonly exec: Executor | null

  constructor(table: string, exec: Executor | null) {
    ident(table)
    this.table = table
    this.exec = exec
  }

  select(columns = '*', options?: { count?: 'exact'; head?: boolean }) {
    if (this.action === 'select') {
      this.columns = columns
      this.countExact = options?.count === 'exact'
      this.headOnly = Boolean(options?.head)
    } else {
      this.returning = columns
    }
    return this
  }

  insert(rows: Record<string, unknown> | Record<string, unknown>[]) {
    this.action = 'insert'
    this.payload = rows
    return this
  }

  update(values: Record<string, unknown>) {
    this.action = 'update'
    this.payload = values
    return this
  }

  delete() {
    this.action = 'delete'
    return this
  }

  private filter(op: FilterOp, column: string, value: unknown) {
    ident(column)
    this.filters.push({ op, column, value })
    return this
  }
  eq(column: string, value: unknown) { return this.filter('eq', column, value) }
  neq(column: string, value: unknown) { return this.filter('neq', column, value) }
  gt(column: string, value: unknown) { return this.filter('gt', column, value) }
  gte(column: string, value: unknown) { return this.filter('gte', column, value) }
  lt(column: string, value: unknown) { return this.filter('lt', column, value) }
  lte(column: string, value: unknown) { return this.filter('lte', column, value) }
  ilike(column: string, value: unknown) { return this.filter('ilike', column, value) }

  order(column: string, options?: { ascending?: boolean }) {
    ident(column)
    this.orders.push({ column, ascending: options?.ascending ?? true })
    return this
  }

  limit(count: number) {
    this.limitCount = Math.max(0, Math.floor(count))
    return this
  }

  single(): QueryBuilder<any> {
    this.singleMode = 'single'
    return this as unknown as QueryBuilder<any>
  }

  maybeSingle(): QueryBuilder<any> {
    this.singleMode = 'maybe'
    return this as unknown as QueryBuilder<any>
  }

  /** Exposed for unit tests: the SQL this builder would run. */
  build(): BuiltQuery {
    const values: unknown[] = []
    const param = (v: unknown) => {
      values.push(v)
      return `$${values.length}`
    }
    const where = () => {
      if (this.filters.length === 0) return ''
      const clauses = this.filters.map((f) => {
        if (f.op === 'eq' && f.value === null) return `${ident(f.column)} IS NULL`
        if (f.op === 'neq' && f.value === null) return `${ident(f.column)} IS NOT NULL`
        return `${ident(f.column)} ${OPS[f.op]} ${param(f.value)}`
      })
      return ` WHERE ${clauses.join(' AND ')}`
    }
    const table = ident(this.table)

    if (this.action === 'select') {
      if (this.headOnly) {
        return { text: `SELECT count(*)::int AS count FROM ${table} t${where()}`, values, kind: 'count' }
      }
      let text = `SELECT ${buildSelectList(this.columns)} FROM ${table} t${where()}`
      if (this.orders.length) {
        text += ` ORDER BY ${this.orders.map((o) => `t.${ident(o.column)} ${o.ascending ? 'ASC' : 'DESC'}`).join(', ')}`
      }
      if (this.limitCount !== null) text += ` LIMIT ${this.limitCount}`
      return { text, values, kind: 'rows' }
    }

    if (this.action === 'insert') {
      const rows = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]
      if (rows.length === 0) throw new Error('Nothing to insert')
      const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
      columns.forEach((c) => ident(c))
      const tuples = rows.map(
        (r) => `(${columns.map((c) => (c in r ? param(serialise(r[c])) : 'DEFAULT')).join(', ')})`,
      )
      const text = `INSERT INTO ${table} (${columns.map(ident).join(', ')}) VALUES ${tuples.join(', ')}${returningList(this.returning)}`
      return { text, values, kind: 'rows' }
    }

    if (this.action === 'update') {
      const entries = Object.entries(this.payload ?? {})
      if (entries.length === 0) throw new Error('Nothing to update')
      const sets = entries.map(([c, v]) => `${ident(c)} = ${param(serialise(v))}`)
      const text = `UPDATE ${table} SET ${sets.join(', ')}${where()}${returningList(this.returning)}`
      return { text, values, kind: 'rows' }
    }

    return { text: `DELETE FROM ${table}${where()}${returningList(this.returning)}`, values, kind: 'rows' }
  }

  private async run(): Promise<DbResult<T>> {
    if (!this.exec) {
      return { data: null as T, error: { message: 'Database not configured.' }, count: null }
    }
    if (this.action !== 'select' && this.filters.length === 0 && this.action !== 'insert') {
      return { data: null as T, error: { message: 'Refusing to update or delete without a filter.' }, count: null }
    }
    try {
      const built = this.build()
      const { rows } = await this.exec(built.text, built.values)
      if (built.kind === 'count') {
        return { data: null as T, error: null, count: Number(rows[0]?.count ?? 0) }
      }
      const returnsRows = this.action === 'select' || this.returning !== null
      if (!returnsRows) return { data: null as T, error: null, count: null }
      if (this.singleMode) {
        if (rows.length > 1) {
          return { data: null as T, error: { message: 'More than one row returned.', code: 'PGRST116' }, count: null }
        }
        if (rows.length === 0) {
          return this.singleMode === 'single'
            ? { data: null as T, error: { message: 'No rows returned.', code: 'PGRST116' }, count: null }
            : { data: null as T, error: null, count: null }
        }
        return { data: rows[0] as T, error: null, count: null }
      }
      return { data: rows as T, error: null, count: this.countExact ? rows.length : null }
    } catch (err) {
      const e = err as { message?: string; code?: string; detail?: string }
      return { data: null as T, error: { message: e.message ?? 'Database error', code: e.code, details: e.detail }, count: null }
    }
  }

  then<R1 = DbResult<T>, R2 = never>(
    onfulfilled?: ((value: DbResult<T>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.run().then(onfulfilled, onrejected)
  }
}

// node-postgres sends JS arrays as Postgres arrays; the app only stores plain
// objects in JSONB columns, so objects go through JSON.stringify.
function serialise(value: unknown) {
  if (value !== null && typeof value === 'object' && !(value instanceof Date) && !Array.isArray(value)) {
    return JSON.stringify(value)
  }
  return value
}

export function createDb(exec: Executor | null) {
  return {
    from<T = any[]>(table: string) {
      return new QueryBuilder<T>(table, exec)
    },
    async rpc<T = any>(fn: string): Promise<DbResult<T>> {
      if (!exec) return { data: null as T, error: { message: 'Database not configured.' }, count: null }
      try {
        const { rows } = await exec(`SELECT ${ident(fn)}() AS result`, [])
        return { data: rows[0]?.result as T, error: null, count: null }
      } catch (err) {
        const e = err as { message?: string; code?: string }
        return { data: null as T, error: { message: e.message ?? 'Database error', code: e.code }, count: null }
      }
    },
  }
}

export type Db = ReturnType<typeof createDb>
