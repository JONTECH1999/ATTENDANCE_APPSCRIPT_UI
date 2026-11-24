import { execFileSync } from 'node:child_process';
import { readFile, readdir, stat, writeFile, rm } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';

const cloudflareRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const repositoryRoot = resolve(cloudflareRoot, '..');
const exportsDirectory = resolve(repositoryRoot, 'supabase-exports');
const configPath = resolve(repositoryRoot, 'wrangler.jsonc');
const wranglerPath = resolve(cloudflareRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const databaseName = 'ascoville-attendance';
const integerFields = new Set([
  'number', 'age', 'years_in_church', 'attendance_count', 'row_number',
  'display_order', 'title_order', 'audio_start_seconds', 'audio_end_seconds', 'record_count'
]);
const numericFields = new Set([
  'attendance_percentage', 'planned_amount', 'paid_amount', 'amount',
  'previous_planned', 'planned', 'previous_paid', 'paid'
]);
const jsonFields = new Set([
  'attendance_records', 'details', 'event_data', 'extra', 'media_paths',
  'member_data', 'row_data', 'schedule_data', 'schedules_data', 'setting_value'
]);
const keyFields = {
  app_settings: ['setting_key'],
  attendance_public_role_unlocks: ['token_hash'],
  attendance_records: ['attendance_id'],
  attendance_role_unlocks: ['user_id', 'role'],
  auditing_collections: ['record_id'],
  auditing_collection_history: ['id'],
  auditing_fund_transactions: ['transaction_id'],
  audit_log: ['id'],
  cleaner_assignments: ['assignment_id'],
  community_posts: ['id'],
  deleted_event_history: ['archive_id'],
  deleted_events: ['event_id'],
  deleted_members: ['member_id'],
  deleted_schedules: ['schedule_id'],
  diary_items: ['id'],
  diary_settings: ['id'],
  diary_topics: ['id'],
  event_schedules: ['schedule_id'],
  events: ['event_id'],
  members: ['member_id'],
  officers_lineup: ['id'],
  profiles: ['id']
};

function parseCell(value, column, collection) {
  if (value === '') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '\\N' || /^null$/i.test(trimmed)) return null;
  if (jsonFields.has(column)) {
    try {
      return JSON.parse(trimmed);
    } catch (error) {
      if (collection === 'app_settings' && column === 'setting_value' && !/^[\[{]/.test(trimmed)) {
        // Supabase exports JSONB string scalars without surrounding JSON quotes.
        return value;
      }
      throw new Error(`Invalid JSON in column "${column}": ${error.message}`);
    }
  }
  if (/^[\[{]/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  const isIntegerId = collection === 'diary_settings' && column === 'id';
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed) &&
      (integerFields.has(column) || numericFields.has(column) || isIntegerId)) {
    const number = Number(trimmed);
    if (Number.isFinite(number)) return number;
  }
  return value;
}

function collectionFromFilename(filename) {
  const match = filename.match(/^(.+)_rows(?: \((\d+)\))?\.csv$/i);
  if (!match) return null;
  return { collection: match[1], duplicateIndex: match[2] ? Number(match[2]) : 0 };
}

async function selectedExportFiles() {
  const candidates = [];
  for (const name of await readdir(exportsDirectory)) {
    const parsedName = collectionFromFilename(name);
    if (!parsedName) continue;
    candidates.push({
      name,
      collection: parsedName.collection,
      duplicateIndex: parsedName.duplicateIndex,
      modifiedAt: (await stat(resolve(exportsDirectory, name))).mtimeMs
    });
  }
  candidates.sort((left, right) =>
    left.collection.localeCompare(right.collection) ||
    right.modifiedAt - left.modifiedAt ||
    left.duplicateIndex - right.duplicateIndex
  );
  const selected = [];
  for (const candidate of candidates) {
    const previous = selected[selected.length - 1];
    if (previous?.collection === candidate.collection) {
      console.warn(`Skipping duplicate ${candidate.name}; using newer ${previous.name}.`);
    } else {
      selected.push(candidate);
    }
  }
  return selected;
}

function documentId(collection, row, rowNumber) {
  let id;
  if (row.id !== null && row.id !== undefined && String(row.id).trim()) {
    id = String(row.id);
  } else {
    const key = keyFields[collection];
    if (key) {
      const values = key.map(field => row[field]);
      if (values.every(value => value !== null && value !== undefined && String(value).trim())) {
        id = values.map(String).join('_');
      } else {
        throw new Error(`Missing document key (${key.join(', ')}) in row ${rowNumber}.`);
      }
    } else if (collection === 'legacy_sheet_rows') {
      const { sheet_name: sheetName, row_number: sourceRow } = row;
      if (sheetName && sourceRow !== null && sourceRow !== undefined) {
        id = `${Buffer.from(String(sheetName)).toString('base64url')}_${sourceRow}`;
      }
    }
  }
  if (!id) throw new Error(`No document key is defined for collection "${collection}".`);
  if (id.includes('/')) throw new Error(`Document ID contains "/" in row ${rowNumber}.`);
  return id;
}

async function readCollection(file) {
  const filePath = resolve(exportsDirectory, file.name);
  const csv = await readFile(filePath, 'utf8');
  let records;
  try {
    records = parse(csv, { columns: true, skip_empty_lines: true, bom: true });
  } catch (error) {
    throw new Error(`Could not parse ${basename(filePath)}: ${error.message}`);
  }
  return records.map((record, index) => {
    try {
      const data = Object.fromEntries(
        Object.entries(record).map(([field, value]) => [field, parseCell(value, field, file.collection)])
      );
      return { id: documentId(file.collection, data, index + 2), data };
    } catch (error) {
      throw new Error(`${basename(filePath)}, row ${index + 2}: ${error.message}`);
    }
  });
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function importStatements(collections) {
  const statements = [];
  let tuples = [];
  let size = 0;
  for (const collection of collections) {
    for (const document of collection.documents) {
      const data = JSON.stringify(document.data);
      if (Buffer.byteLength(data, 'utf8') > 1_900_000) {
        throw new Error(`${collection.name}: a document exceeds D1's 2 MB row limit.`);
      }
      const tuple = `(${sqlString(collection.collection)}, ${sqlString(document.id)}, ${sqlString(data)})`;
      const tupleSize = Buffer.byteLength(tuple, 'utf8');
      if (tupleSize > 90_000) {
        throw new Error(`${collection.name}: a document is too large for safe SQL import.`);
      }
      if (tuples.length && (tuples.length >= 40 || size + tupleSize > 80_000)) {
        statements.push(`INSERT INTO documents (collection, id, data) VALUES ${tuples.join(', ')} ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data;`);
        tuples = [];
        size = 0;
      }
      tuples.push(tuple);
      size += tupleSize;
    }
  }
  if (tuples.length) {
    statements.push(`INSERT INTO documents (collection, id, data) VALUES ${tuples.join(', ')} ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data;`);
  }
  return statements;
}

function runWrangler(args) {
  execFileSync(process.execPath, [wranglerPath, ...args, '--config', configPath], {
    cwd: repositoryRoot,
    stdio: 'inherit'
  });
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const local = process.argv.includes('--local');
  const remote = process.argv.includes('--remote');
  if (!dryRun && local === remote) {
    throw new Error('Choose exactly one target with --local or --remote.');
  }

  const files = await selectedExportFiles();
  if (!files.length) throw new Error(`No *_rows.csv files found in ${exportsDirectory}.`);
  const collections = [];
  let totalRows = 0;
  for (const file of files) {
    const documents = await readCollection(file);
    collections.push({ ...file, documents });
    totalRows += documents.length;
    console.log(`${dryRun ? 'Would import' : 'Ready to import'} ${documents.length} rows into ${file.collection}.`);
  }
  if (dryRun) {
    console.log(`Validated ${totalRows} rows across ${collections.length} collections. No database was changed.`);
    return;
  }

  runWrangler(['d1', 'migrations', 'apply', databaseName, local ? '--local' : '--remote']);
  const sqlPath = resolve(tmpdir(), `ascoville-d1-import-${crypto.randomUUID()}.sql`);
  try {
    await writeFile(sqlPath, importStatements(collections).join('\n'), 'utf8');
    runWrangler(['d1', 'execute', databaseName, local ? '--local' : '--remote', '--file', sqlPath]);
    console.log(`Imported ${totalRows} rows across ${collections.length} collections.`);
  } finally {
    await rm(sqlPath, { force: true });
  }
}

main().catch(error => {
  console.error(error.message || error);
  process.exitCode = 1;
});
