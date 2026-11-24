type JsonRecord = Record<string, any>;

interface D1Result<T = JsonRecord> {
  results: T[];
  success: boolean;
  meta?: { changes?: number };
}

interface D1Prepared {
  bind(...values: any[]): D1Prepared;
  all<T = JsonRecord>(): Promise<D1Result<T>>;
  first<T = JsonRecord>(column?: string): Promise<T | null>;
  run(): Promise<D1Result>;
}

export interface D1Binding {
  prepare(query: string): D1Prepared;
  batch<T = JsonRecord>(statements: D1Prepared[]): Promise<D1Result<T>[]>;
}

interface R2Object {
  key: string;
  size: number;
  etag: string;
  httpMetadata?: { contentType?: string; cacheControl?: string };
  body: ReadableStream;
  writeHttpMetadata(headers: Headers): void;
}

export interface R2Binding {
  put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream, options?: JsonRecord): Promise<unknown>;
  get(key: string): Promise<R2Object | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { prefix?: string; limit?: number }): Promise<{ objects: Array<{ key: string; size: number; httpMetadata?: JsonRecord }> }>;
}

interface D1Filter {
  field: string;
  operator: string;
  value: any;
}

const fieldPath = (field: string) => {
  if (!/^[A-Za-z0-9_]+$/.test(field)) throw new Error('Unsupported field name.');
  return `json_extract(data, '$.${field}')`;
};

function deepMerge(target: JsonRecord, patch: JsonRecord): JsonRecord {
  const result = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      result[key] = value && typeof value === 'object' && !Array.isArray(value) &&
        result[key] && typeof result[key] === 'object' && !Array.isArray(result[key])
        ? deepMerge(result[key], value)
        : value;
    }
  }
  return result;
}

function jsonData(value: string | null | undefined): JsonRecord | undefined {
  if (!value) return undefined;
  return JSON.parse(value);
}

export class D1Snapshot {
  readonly exists: boolean;

  constructor(
    readonly ref: D1DocumentRef,
    private readonly value?: JsonRecord
  ) {
    this.exists = value !== undefined;
  }

  get id() { return this.ref.id; }
  data() { return this.value; }
}

export class D1QuerySnapshot {
  readonly empty: boolean;

  constructor(readonly docs: D1Snapshot[]) {
    this.empty = docs.length === 0;
  }
}

export class D1DocumentRef {
  readonly path: string;

  constructor(
    private readonly db: D1DatabaseAdapter,
    readonly collectionName: string,
    readonly id: string
  ) {
    this.path = `${collectionName}/${id}`;
  }

  async get() {
    const row = await this.db.binding.prepare(
      'SELECT data FROM documents WHERE collection = ? AND id = ?'
    ).bind(this.collectionName, this.id).first<{ data: string }>();
    return new D1Snapshot(this, jsonData(row?.data));
  }
}

export class D1Query {
  protected filters: D1Filter[] = [];
  protected orders: Array<{ field: string; direction: 'asc' | 'desc' }> = [];
  protected maxRows?: number;
  protected offsetRows = 0;
  protected cursor?: any[];

  constructor(protected readonly db: D1DatabaseAdapter, protected readonly collectionName: string) {}

  where(field: string, operator: string, value: any) {
    this.filters.push({ field, operator, value });
    return this;
  }
  orderBy(field: string, direction: 'asc' | 'desc' = 'asc') {
    this.orders.push({ field, direction });
    return this;
  }
  limit(count: number) { this.maxRows = Math.max(0, count); return this; }
  offset(count: number) { this.offsetRows = Math.max(0, count); return this; }
  startAfter(...values: any[]) { this.cursor = values; return this; }

  async get() {
    const clauses = ['collection = ?'];
    const values: any[] = [this.collectionName];
    for (const filter of this.filters) {
      const expression = fieldPath(filter.field);
      if (filter.operator === 'in') {
        const options = Array.isArray(filter.value) ? filter.value : [];
        if (!options.length) {
          clauses.push('0');
        } else {
          clauses.push(`${expression} IN (${options.map(() => '?').join(', ')})`);
          values.push(...options);
        }
      } else {
        const sqlOperator = ({ '==': '=', '=': '=', '!=': '<>', '>': '>', '>=': '>=', '<': '<', '<=': '<=' } as Record<string, string>)[filter.operator];
        if (!sqlOperator) throw new Error(`Unsupported D1 query operator: ${filter.operator}`);
        if (filter.value === null && ['=', '<>'].includes(sqlOperator)) {
          clauses.push(`${expression} IS ${sqlOperator === '=' ? '' : 'NOT '}NULL`);
        } else {
          clauses.push(`${expression} ${sqlOperator} ?`);
          values.push(filter.value);
        }
      }
    }

    if (this.cursor && this.orders.length) {
      const cursorClauses: string[] = [];
      for (let index = 0; index < this.orders.length; index += 1) {
        const parts: string[] = [];
        for (let prior = 0; prior < index; prior += 1) {
          parts.push(`${fieldPath(this.orders[prior].field)} = ?`);
          values.push(this.cursor[prior]);
        }
        const order = this.orders[index];
        const comparison = order.direction === 'asc' ? '>' : '<';
        parts.push(`${fieldPath(order.field)} ${comparison} ?`);
        values.push(this.cursor[index]);
        cursorClauses.push(`(${parts.join(' AND ')})`);
      }
      clauses.push(`(${cursorClauses.join(' OR ')})`);
    }

    let sql = `SELECT id, data FROM documents WHERE ${clauses.join(' AND ')}`;
    if (this.orders.length) {
      sql += ` ORDER BY ${this.orders.map(order =>
        `${fieldPath(order.field)} ${order.direction.toUpperCase()}`
      ).join(', ')}`;
    } else {
      sql += ' ORDER BY id';
    }
    if (this.maxRows !== undefined) {
      sql += ' LIMIT ?';
      values.push(this.maxRows);
    }
    if (this.offsetRows) {
      if (this.maxRows === undefined) sql += ' LIMIT -1';
      sql += ' OFFSET ?';
      values.push(this.offsetRows);
    }
    const result = await this.db.binding.prepare(sql).bind(...values).all<{ id: string; data: string }>();
    return new D1QuerySnapshot((result.results || []).map(row =>
      new D1Snapshot(new D1DocumentRef(this.db, this.collectionName, row.id), jsonData(row.data))
    ));
  }
}

export class D1Collection extends D1Query {
  doc(id: string = crypto.randomUUID()) {
    return new D1DocumentRef(this.db, this.collectionName, String(id));
  }
}

interface PendingWrite {
  kind: 'set' | 'create' | 'update' | 'delete';
  ref: D1DocumentRef;
  data?: JsonRecord;
  merge?: boolean;
}

class D1Batch {
  private writes: PendingWrite[] = [];
  protected expected = new Map<string, { ref: D1DocumentRef; data: string | null }>();
  protected guarded = new Set<string>();

  constructor(protected readonly db: D1DatabaseAdapter) {}

  set(ref: D1DocumentRef, data: JsonRecord, options?: { merge?: boolean }) {
    this.writes.push({ kind: 'set', ref, data, merge: options?.merge });
    return this;
  }
  create(ref: D1DocumentRef, data: JsonRecord) {
    this.writes.push({ kind: 'create', ref, data });
    return this;
  }
  update(ref: D1DocumentRef, data: JsonRecord) {
    this.writes.push({ kind: 'update', ref, data });
    return this;
  }
  delete(ref: D1DocumentRef) {
    this.writes.push({ kind: 'delete', ref });
    return this;
  }

  protected remember(snapshot: D1Snapshot, guard = false) {
    const data = snapshot.data();
    this.expected.set(snapshot.ref.path, {
      ref: snapshot.ref,
      data: data === undefined ? null : JSON.stringify(data)
    });
    if (guard) this.guarded.add(snapshot.ref.path);
  }

  async commit() {
    const writeStatements: D1Prepared[] = [];
    const refsToRead = [...new Map(this.writes
      .filter(write => write.kind === 'update' || write.merge)
      .filter(write => !this.expected.has(write.ref.path))
      .map(write => [write.ref.path, write.ref])).values()];
    for (const snapshot of await this.db.getMany(refsToRead)) this.remember(snapshot);

    for (const write of this.writes) {
      const key = write.ref.path;
      if (write.kind === 'delete') {
        writeStatements.push(this.db.binding.prepare(
          'DELETE FROM documents WHERE collection = ? AND id = ?'
        ).bind(write.ref.collectionName, write.ref.id));
        continue;
      }
      let data = write.data || {};
      if (write.kind === 'update' || write.merge) {
        const expected = this.expected.get(key)!;
        if (write.kind === 'update' && expected.data === null) {
          throw new Error(`Document ${write.ref.path} does not exist.`);
        }
        data = deepMerge(jsonData(expected.data) || {}, data);
      }
      const sql = write.kind === 'create'
        ? 'INSERT INTO documents (collection, id, data) VALUES (?, ?, ?)'
        : 'INSERT INTO documents (collection, id, data) VALUES (?, ?, ?) ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data';
      writeStatements.push(this.db.binding.prepare(sql).bind(
        write.ref.collectionName, write.ref.id, JSON.stringify(data)
      ));
    }
    if (!writeStatements.length && !this.guarded.size) return;

    const keysToAssert = new Set(this.guarded);
    for (const write of this.writes) {
      if (this.expected.has(write.ref.path)) keysToAssert.add(write.ref.path);
    }
    const assertions = [...keysToAssert].map(key => {
      const expected = this.expected.get(key)!;
      return this.db.binding.prepare(
        'INSERT INTO transaction_assertions (ok) SELECT CASE WHEN (SELECT data FROM documents WHERE collection = ? AND id = ?) IS ? THEN 1 ELSE 0 END'
      ).bind(expected.ref.collectionName, expected.ref.id, expected.data);
    });
    const statements = [...assertions, ...writeStatements];
    if (assertions.length) {
      statements.push(this.db.binding.prepare('DELETE FROM transaction_assertions'));
    }
    try {
      await this.db.binding.batch(statements);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE constraint failed: documents\.collection, documents\.id/.test(message)) {
        throw new Error('A document with the same identifier already exists.');
      }
      if (/CHECK constraint failed: ok/.test(message)) {
        throw new Error('The data changed while it was being saved. Refresh and try again.');
      }
      throw error;
    }
  }
}

class D1Transaction extends D1Batch {
  async get(ref: D1DocumentRef) {
    const snapshot = await ref.get();
    this.remember(snapshot, true);
    return snapshot;
  }

  async getMany(refs: D1DocumentRef[]) {
    const snapshots = await this.db.getMany(refs);
    snapshots.forEach(snapshot => this.remember(snapshot, true));
    return snapshots;
  }

  async query(query: D1Query) {
    const snapshot = await query.get();
    snapshot.docs.forEach(doc => this.remember(doc));
    return snapshot;
  }
}

export class D1DatabaseAdapter {
  constructor(readonly binding: D1Binding) {}

  async getMany(refs: D1DocumentRef[]) {
    const grouped = new Map<string, D1DocumentRef[]>();
    for (const ref of refs) {
      const group = grouped.get(ref.collectionName) || [];
      group.push(ref);
      grouped.set(ref.collectionName, group);
    }
    const found = new Map<string, D1Snapshot>();
    for (const [collectionName, collectionRefs] of grouped) {
      for (let offset = 0; offset < collectionRefs.length; offset += 90) {
        const chunk = collectionRefs.slice(offset, offset + 90);
        const rows = await this.binding.prepare(
          `SELECT id, data FROM documents WHERE collection = ? AND id IN (${chunk.map(() => '?').join(', ')})`
        ).bind(collectionName, ...chunk.map(ref => ref.id)).all<{ id: string; data: string }>();
        for (const row of rows.results || []) {
          const ref = chunk.find(item => item.id === row.id)!;
          found.set(ref.path, new D1Snapshot(ref, jsonData(row.data)));
        }
      }
    }
    return refs.map(ref => found.get(ref.path) || new D1Snapshot(ref));
  }

  collection(name: string) {
    return new D1Collection(this, name);
  }
  batch() {
    return new D1Batch(this);
  }
  async runTransaction<T>(callback: (transaction: D1Transaction) => Promise<T>) {
    const transaction = new D1Transaction(this);
    const result = await callback(transaction);
    await transaction.commit();
    return result;
  }
}

export class R2MediaStorage {
  constructor(
    private readonly bucketBinding: R2Binding | undefined,
    private readonly database: D1DatabaseAdapter,
    private readonly baseUrl: string
  ) {}

  get enabled() {
    return Boolean(this.bucketBinding);
  }

  bucket(prefix: string) {
    return new R2MediaBucket(this.bucketBinding, this.database, this.baseUrl, prefix);
  }
}

class R2MediaBucket {
  constructor(
    private readonly bucketBinding: R2Binding | undefined,
    private readonly database: D1DatabaseAdapter,
    private readonly baseUrl: string,
    private readonly prefix: string
  ) {}

  private key(path: string) {
    const normalized = path.replace(/^\/+/, '');
    if (!normalized || normalized.split('/').some(part => part === '.' || part === '..')) {
      throw new Error('Invalid media path.');
    }
    return `${this.prefix}/${normalized}`;
  }

  async upload(path: string, bytes: Uint8Array, options: { contentType?: string; upsert?: boolean; cacheControl?: string } = {}) {
    if (!this.bucketBinding) return { error: new Error('Media uploads are disabled on this deployment.') };
    try {
      await this.bucketBinding.put(this.key(path), bytes, {
        httpMetadata: { contentType: options.contentType || 'application/octet-stream', cacheControl: 'private, max-age=31536000' }
      });
      return { error: null };
    } catch (error) {
      return { error };
    }
  }

  async createSignedUploadUrl(path: string, options: { contentType?: string } = {}) {
    if (!this.bucketBinding) {
      return { data: null, error: new Error('Media uploads are disabled on this deployment.') };
    }
    try {
      const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await this.database.binding.prepare('DELETE FROM upload_tokens WHERE expires_at <= ?')
        .bind(new Date().toISOString()).run();
      await this.database.binding.prepare(
        'INSERT INTO upload_tokens (token_hash, bucket, object_path, content_type, expires_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(tokenHash, this.prefix, path, options.contentType || '', expiresAt).run();
      return { data: { signedUrl: `${this.baseUrl}/upload?token=${encodeURIComponent(token)}` }, error: null };
    } catch (error) {
      return { data: null, error };
    }
  }

  async list(folder: string, options: { search?: string; limit?: number } = {}) {
    if (!this.bucketBinding) return { data: [], error: null };
    try {
      const folderPath = folder ? `${folder.replace(/\/+$/, '')}/` : '';
      const prefix = `${this.prefix}/${folderPath}${options.search || ''}`;
      const result = await this.bucketBinding.list({ prefix, limit: options.limit || 100 });
      return {
        data: result.objects.map(object => ({
          name: object.key.slice(`${this.prefix}/`.length),
          metadata: { size: object.size, mimetype: object.httpMetadata?.contentType }
        })),
        error: null
      };
    } catch (error) {
      return { data: null, error };
    }
  }

  async remove(paths: string[]) {
    if (!this.bucketBinding) return { error: null };
    try {
      await this.bucketBinding.delete(paths.map(path => this.key(path)));
      return { error: null };
    } catch (error) {
      return { error };
    }
  }

  getPublicUrl(path: string) {
    if (!this.bucketBinding) return { data: { publicUrl: '' } };
    const encoded = path.split('/').map(segment => encodeURIComponent(segment)).join('/');
    return { data: { publicUrl: `${this.baseUrl}/media/${encodeURIComponent(this.prefix)}/${encoded}` } };
  }

  async ensurePrivateCache(path: string) {
    if (!this.bucketBinding) return;
    const key = this.key(path);
    const object = await this.bucketBinding.get(key);
    if (!object) throw new Error(`Media object ${key} was not found.`);
    await this.bucketBinding.put(key, object.body, {
      httpMetadata: { ...object.httpMetadata, cacheControl: 'private, max-age=31536000' }
    });
  }
}

export async function uploadMedia(request: Request, env: { DB: D1Binding; MEDIA?: R2Binding }) {
  if (!env.MEDIA) {
    return new Response('Media uploads are disabled on this deployment.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' }
    });
  }
  const token = new URL(request.url).searchParams.get('token') || '';
  if (request.method !== 'PUT' || !token) return new Response('Upload not found.', { status: 404 });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const tokenHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const now = new Date().toISOString();
  const record = await env.DB.prepare(
    'SELECT token_hash, bucket, object_path, content_type FROM upload_tokens WHERE token_hash = ? AND expires_at > ?'
  ).bind(tokenHash, now).first<{ token_hash: string; bucket: string; object_path: string; content_type: string }>();
  if (!record) return new Response('Upload URL has expired or was already used.', { status: 403 });
  if (!['youth-diary', 'community-posts', 'officer-profiles'].includes(record.bucket) ||
      !record.object_path || record.object_path.split('/').some(part => part === '.' || part === '..')) {
    return new Response('Invalid upload target.', { status: 400 });
  }
  const contentType = request.headers.get('content-type') || 'application/octet-stream';
  if (record.content_type && contentType !== record.content_type) {
    return new Response('The uploaded file type does not match the authorized type.', { status: 400 });
  }
  const claimed = await env.DB.prepare(
    'DELETE FROM upload_tokens WHERE token_hash = ? AND expires_at > ? RETURNING token_hash'
  ).bind(tokenHash, now).first();
  if (!claimed) return new Response('Upload URL has expired or was already used.', { status: 403 });
  await env.MEDIA.put(`${record.bucket}/${record.object_path}`, request.body!, {
    httpMetadata: { contentType, cacheControl: 'private, max-age=31536000' }
  });
  return new Response(null, { status: 204 });
}

export async function serveMedia(request: Request, env: { MEDIA?: R2Binding }) {
  if (!env.MEDIA) {
    return new Response('Media is unavailable on this deployment.', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' }
    });
  }
  const url = new URL(request.url);
  const [bucketName, ...pathParts] = url.pathname.slice('/media/'.length).split('/');
  let objectPath: string;
  try {
    objectPath = pathParts.map(segment => decodeURIComponent(segment)).join('/');
  } catch {
    return new Response('Invalid media path.', { status: 400 });
  }
  if (!['youth-diary', 'community-posts', 'officer-profiles'].includes(bucketName) ||
      !objectPath || objectPath.split('/').some(part => part === '.' || part === '..')) {
    return new Response('Media not found.', { status: 404 });
  }
  const object = await env.MEDIA.get(`${bucketName}/${objectPath}`);
  if (!object) return new Response('Media not found.', { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'private, max-age=31536000');
  headers.set('Vary', 'Cookie');
  headers.set('ETag', object.etag);
  return new Response(object.body, { headers });
}
