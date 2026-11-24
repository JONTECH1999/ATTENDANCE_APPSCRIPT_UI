import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const tables = [
  { key: 'members', table: 'members', order: ['member_id'] },
  { key: 'events', table: 'events', order: ['event_id'] },
  { key: 'schedules', table: 'event_schedules', order: ['event_id', 'schedule_id'] },
  { key: 'attendance', table: 'attendance_records', order: ['event_date', 'attendance_id'] },
  { key: 'collections', table: 'auditing_collections', order: ['month', 'member_id'] },
  { key: 'fundTransactions', table: 'auditing_fund_transactions', order: ['date', 'transaction_id'] },
  { key: 'collectionHistory', table: 'auditing_collection_history', order: ['changed_at', 'id'] },
  { key: 'cleaners', table: 'cleaner_assignments', order: ['event_date', 'assignment_id'] },
  { key: 'archives', table: 'deleted_event_history', order: ['deleted_at', 'archive_id'] },
  { key: 'auditLog', table: 'audit_log', order: ['id'] },
  { key: 'deletedMembers', table: 'deleted_members', order: ['member_id'] },
  { key: 'deletedEvents', table: 'deleted_events', order: ['event_id'] },
  { key: 'deletedSchedules', table: 'deleted_schedules', order: ['schedule_id'] },
  { key: 'legacyRows', table: 'legacy_sheet_rows', order: ['sheet_name', 'row_number'] }
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json'
    }
  });
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function fetchAll(client: SupabaseClient, table: string, order: string[]) {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    let query = client.from(table).select('*');
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

Deno.serve(async request => {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  const expectedToken = Deno.env.get('SHEETS_SYNC_TOKEN');
  if (!expectedToken) return jsonResponse({ error: 'Sheets sync is not configured.' }, 503);
  const providedToken = request.headers.get('x-sheets-sync-token') || '';
  if (!constantTimeEqual(providedToken, expectedToken)) {
    return jsonResponse({ error: 'Sheets sync authorization failed.' }, 401);
  }

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) throw new Error('Supabase function environment is not configured.');

    const client = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const entries = await Promise.all(tables.map(async item => [
      item.key,
      await fetchAll(client, item.table, item.order)
    ] as const));
    return jsonResponse({
      version: 1,
      generatedAt: new Date().toISOString(),
      tables: Object.fromEntries(entries)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Sheets export failed:', message);
    return jsonResponse({ error: 'Supabase data could not be exported.' }, 500);
  }
});
