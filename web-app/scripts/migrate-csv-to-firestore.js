import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { parse } from 'csv-parse/sync';

const appRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repositoryRoot = resolve(appRoot, '..');
const exportsDirectory = resolve(repositoryRoot, 'supabase-exports');
const serviceAccountPath = resolve(repositoryRoot, 'serviceAccountKey.json');
const integerFields = new Set([
  'number',
  'age',
  'years_in_church',
  'attendance_count',
  'row_number',
  'display_order',
  'title_order',
  'audio_start_seconds',
  'audio_end_seconds',
  'record_count'
]);
const numericFields = new Set([
  'attendance_percentage',
  'planned_amount',
  'paid_amount',
  'amount'
]);
const jsonFields = new Set([
  'attendance_records',
  'extra',
  'member_data',
  'row_data'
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

function parseCell(value, column) {
  if (value === '') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '\\N' || /^null$/i.test(trimmed)) return null;
  if (/^(true|false)$/i.test(trimmed)) return trimmed.toLowerCase() === 'true';
  if (jsonFields.has(column) || /^[\[{]/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch (error) {
      if (jsonFields.has(column)) {
        throw new Error(`Invalid JSON in column "${column}": ${error.message}`);
      }
    }
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed) &&
    (integerFields.has(column) || numericFields.has(column))) {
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
  const names = await readdir(exportsDirectory);
  const candidates = [];
  for (const name of names) {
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
  const documents = records.map((record, index) => {
    try {
      const data = Object.fromEntries(
        Object.entries(record).map(([field, value]) => [field, parseCell(value, field)])
      );
      return { id: documentId(file.collection, data, index + 2), data };
    } catch (error) {
      throw new Error(`${basename(filePath)}, row ${index + 2}: ${error.message}`);
    }
  });
  return documents;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const files = await selectedExportFiles();
  if (!files.length) throw new Error(`No *_rows.csv files found in ${exportsDirectory}.`);

  const collections = [];
  for (const file of files) {
    const documents = await readCollection(file);
    collections.push({ ...file, documents });
    console.log(`${dryRun ? 'Would import' : 'Ready to import'} ${documents.length} rows into ${file.collection}.`);
  }
  if (dryRun) return;

  const serviceAccount = JSON.parse(await readFile(serviceAccountPath, 'utf8'));
  const app = initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
  try {
    const db = getFirestore(app);
    for (const collection of collections) {
      for (let offset = 0; offset < collection.documents.length; offset += 500) {
        const batch = db.batch();
        const chunk = collection.documents.slice(offset, offset + 500);
        for (const document of chunk) {
          batch.set(db.collection(collection.collection).doc(document.id), document.data);
        }
        await batch.commit();
        console.log(`Imported ${Math.min(offset + chunk.length, collection.documents.length)}/${collection.documents.length} rows into ${collection.collection}.`);
      }
    }
  } finally {
    await app.delete();
  }
}

main().catch(error => {
  console.error(error.message || error);
  process.exitCode = 1;
});
