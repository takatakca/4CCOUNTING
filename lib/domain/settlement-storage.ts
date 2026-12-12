// Keep the same app_docs records the dashboard, account export and existing installs already read.
import { Client } from 'pg';
import { getStore } from '../core/store';
import type { SettlementRecord } from './settlements';

type SettlementDoc = {
  collection: 'settlements' | 'settlement_allocations';
  id: string;
  data: SettlementRecord | { settlementId: string; paymentId: string };
  at: string;
};

function documents(mid: string, record: SettlementRecord): SettlementDoc[] {
  const at = record.settledAt + 'T12:00:00.000Z';
  return [
    { collection: 'settlements', id: mid + ':' + record.settlementId, data: record, at },
    ...record.paymentIds.map(paymentId => ({
      collection: 'settlement_allocations' as const, id: mid + ':' + paymentId,
      data: { settlementId: record.settlementId, paymentId }, at,
    })),
  ];
}

function checkExisting(wanted: SettlementDoc, existing: SettlementDoc['data']) {
  if ('paymentId' in wanted.data) {
    if (existing.settlementId !== wanted.data.settlementId)
      throw new Error(`Clover payment ${wanted.data.paymentId} is already allocated to settlement ${existing.settlementId}.`);
  } else if (!('rowSha256' in existing) || existing.rowSha256 !== wanted.data.rowSha256) {
    throw new Error(`Settlement ${wanted.data.settlementId} already exists with different source data; it was not overwritten.`);
  }
}

async function writePostgres(url: string, mid: string, records: SettlementRecord[]) {
  const db = new Client({ connectionString: url });
  await db.connect();
  const added: SettlementRecord[] = [];
  try {
    await db.query('BEGIN');
    // Serialize this merchant across app replicas. Clover lookups finished before the transaction.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['settlements:' + mid]);
    for (const record of records) {
      for (const doc of documents(mid, record)) {
        const result = await db.query(
          'INSERT INTO app_docs (collection,id,merchant_id,at,data) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (collection,id) DO NOTHING',
          [doc.collection, doc.id, mid, doc.at, doc.data]);
        if (result.rowCount) {
          if (doc.collection === 'settlements') added.push(record);
        } else {
          const existing = await db.query('SELECT data FROM app_docs WHERE collection=$1 AND id=$2 AND merchant_id=$3', [doc.collection, doc.id, mid]);
          if (!existing.rowCount) throw new Error('Settlement storage conflict.');
          checkExisting(doc, existing.rows[0].data);
        }
      }
    }
    await db.query('COMMIT');
    return added;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    await db.end();
  }
}

let memoryWrites = Promise.resolve();
function writeMemory(mid: string, records: SettlementRecord[]) {
  const store = getStore();
  const write = memoryWrites.then(async () => {
    const pending: SettlementDoc[] = [];
    const added: SettlementRecord[] = [];
    for (const record of records) {
      for (const doc of documents(mid, record)) {
        const existing = await store.get<SettlementDoc['data']>(doc.collection, doc.id);
        if (existing) {
          checkExisting(doc, existing.data);
        } else {
          pending.push(doc);
          if (doc.collection === 'settlements') added.push(record);
        }
      }
    }
    for (const doc of pending) await store.put(doc.collection, doc.id, mid, doc.data, doc.at);
    return added;
  });
  memoryWrites = write.then(() => {}, () => {});
  return write;
}

export function storeVerifiedSettlements(mid: string, records: SettlementRecord[]) {
  const url = process.env.DATABASE_URL?.trim();
  return url ? writePostgres(url, mid, records) : writeMemory(mid, records);
}
