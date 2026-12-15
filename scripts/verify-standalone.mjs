// Production-build integration receipt. GitHub Actions' disposable PostgreSQL 16 only.
// All requests and synthetic credentials remain local to the runner. Never point this at a live database.
import { createCipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';

const checks = [];
const check = (condition, label) => {
  if (!condition) throw new Error('Failed: ' + label);
  checks.push(label);
  console.log('PASS ' + label);
};
function command(program, args, input) {
  const result = spawnSync(program, args, { input, maxBuffer: 16 * 1024 * 1024, timeout: 30_000 });
  if (result.error || result.status !== 0) throw new Error('Failed local command: ' + program + ' ' + args[0]);
  return result.stdout;
}
function hash(value) { return createHash('sha256').update(value).digest('hex'); }

const port = process.env.SMOKE_POSTGRES_PORT ?? '';
const container = process.env.SMOKE_POSTGRES_CONTAINER ?? '';
if (process.env.GITHUB_ACTIONS !== 'true' || !/^\d{1,5}$/.test(port) ||
    Number(port) < 1 || Number(port) > 65535 || !/^[a-f0-9]{12,64}$/.test(container)) {
  throw new Error('Standalone smoke is restricted to the disposable GitHub Actions service.');
}
check(command('docker', ['inspect', '--format', '{{.Config.Image}}', container]).toString().trim() === 'postgres:16',
  'Disposable postgres:16 container identity');
check(command('docker', ['port', container, '5432/tcp']).toString().split('\n').some(line => line.trim().endsWith(':' + port)),
  'Verified mapped loopback service port');
const suffix = randomBytes(6).toString('hex');
const sourceDb = 'smoke_src_' + suffix;
const restoredDb = 'smoke_restore_' + suffix;
async function query(database, sql, values = []) {
  if (!['postgres', sourceDb, restoredDb].includes(database)) throw new Error('Invalid local smoke database.');
  const client = new pg.Client({ host: '127.0.0.1', port: Number(port), user: 'postgres', database, connectionTimeoutMillis: 5000 });
  await client.connect();
  try { return await client.query(sql, values); } finally { await client.end(); }
}
const version = (await query('postgres', 'SHOW server_version')).rows[0].server_version;
check(/^16\./.test(version), 'PostgreSQL 16 server');
await query('postgres', 'CREATE DATABASE ' + sourceDb);
await query('postgres', 'CREATE DATABASE ' + restoredDb);
console.log('Created two isolated disposable databases; no existing database is altered.');

const root = process.cwd();
const standalone = resolve(root, '.next/standalone');
check(existsSync(resolve(standalone, 'server.js')), 'Next.js standalone artifact exists');
for (const [from, to] of [['.next/static', '.next/static'], ['public', 'public'], ['docs', 'docs']]) {
  cpSync(resolve(root, from), resolve(standalone, to), { recursive: true });
}
const builtSha = command('git', ['rev-parse', 'HEAD']).toString().trim();
const builtTree = command('git', ['rev-parse', 'HEAD^{tree}']).toString().trim();
check(/^[a-f0-9]{40}$/.test(builtSha) && /^[a-f0-9]{40}$/.test(builtTree), 'Built checkout SHA and tree');

const sessionKey = randomBytes(32).toString('hex');
const suiteKey = randomBytes(32).toString('hex');
const encryptionKey = randomBytes(32);
const fixtureToken = randomBytes(24).toString('hex');
const synthetic = 'SMOKEMERCHANT01';
const other = 'SMOKEMERCHANT02';
const paymentId = 'SMOKEPAY1';
const day = '2026-11-01';
const placedAt = '2026-11-02T04:45:00.000Z';
const first = '2026-11-02T04:46:00.000Z';
const later = '2026-11-02T05:05:00.000Z';
const tender = { label: 'Visa', labelKey: 'com.clover.tender.credit_card' };
const refund = { id: 'SMOKEREF1', amount: 235, createdTime: Date.parse(placedAt), payment: { id: paymentId, tender } };
const payment = { id: paymentId, result: 'SUCCESS', amount: 1250, taxAmount: 150, tipAmount: 200, tender,
  taxRates: { elements: [{ name: 'TPS', rate: 500000 }, { name: 'TVQ', rate: 997500 }] },
  refunds: { elements: [refund] } };
let providerCalls = 0;
let unexpectedProviderCalls = 0;
const provider = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  let answer;
  if (req.method === 'GET' && req.headers.authorization === 'Bearer ' + fixtureToken) {
    if (path === '/v3/merchants/' + synthetic + '/payments') answer = { elements: [payment] };
    if (path === '/v3/merchants/' + synthetic + '/refunds') answer = { elements: [refund] };
    if (path === '/v3/merchants/' + synthetic + '/payments/' + paymentId) answer = payment;
    if (path === '/v3/merchants/' + other + '/payments' || path === '/v3/merchants/' + other + '/refunds') answer = { elements: [] };
  }
  if (answer === undefined) { unexpectedProviderCalls++; res.writeHead(404).end(); return; }
  providerCalls++;
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const providerOrigin = 'http://127.0.0.1:' + provider.address().port;

let child;
let appOrigin;
async function stopApp() {
  if (!child) return;
  const current = child;
  child = undefined;
  if (current.exitCode === null && current.signalCode === null) {
    const done = once(current, 'exit');
    current.kill('SIGTERM');
    await Promise.race([done, sleep(3000)]);
    if (current.exitCode === null && current.signalCode === null) {
      current.kill('SIGKILL');
      await done;
    }
  }
}
async function startApp(database) {
  // Allocate an ephemeral local port and then release it for the standalone process.
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const p = socket.address().port;
  await new Promise((yes, no) => socket.close(e => e ? no(e) : yes()));
  appOrigin = 'http://127.0.0.1:' + p;
  // Explicit environment allowlist: no inherited deployment or provider credentials.
  child = spawn(process.execPath, ['server.js'], {
    cwd: standalone, stdio: 'ignore',
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TZ: 'UTC',
      NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(p),
      DATABASE_URL: 'postgresql://postgres@127.0.0.1:' + port + '/' + database,
      SOURCE_COMMIT: builtSha, APP_BASE_URL: appOrigin, CLOVER_APP_ID: 'VQTZE8C31D8MW',
      CLOVER_API_BASE: providerOrigin, CLOVER_WEB_URL: providerOrigin,
      CLOVER_CLIENT_SECRET: randomBytes(32).toString('hex'), CLOVER_WEBHOOK_AUTH: randomBytes(32).toString('hex'),
      SESSION_SECRET: sessionKey, TOKEN_ENCRYPTION_KEY: encryptionKey.toString('hex'),
      FOODHUB_URL: providerOrigin, FOODHUB_SUITE_SECRET: suiteKey, NEXT_TELEMETRY_DISABLED: '1' },
  });
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Standalone process exited before health.');
    try {
      const res = await fetch(appOrigin + '/api/health', { redirect: 'manual', signal: AbortSignal.timeout(1500) });
      if (res.status === 200) { await res.body?.cancel(); return; }
      await res.body?.cancel();
    } catch { /* local server starting */ }
    await sleep(250);
  }
  throw new Error('Standalone server did not become healthy.');
}
function sealedToken() {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const data = Buffer.concat([cipher.update(fixtureToken, 'utf8'), cipher.final()]);
  return 'enc:v1:' + [iv, cipher.getAuthTag(), data].map(x => x.toString('base64url')).join('.');
}
function cookie(mid = synthetic, role = 'manager') {
  const body = Buffer.from(JSON.stringify({ m: mid, e: 'SMOKEEMPLOYEE1', r: role, n: 'Synthetic test', x: Math.floor(Date.now()/1000) + 3600 })).toString('base64url');
  return '4ccounting_session=' + encodeURIComponent(body + '.' + createHmac('sha256', sessionKey).update('session:' + body).digest('hex'));
}
async function request(path, expected, options = {}) {
  const res = await fetch(appOrigin + path, { ...options, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  if (res.status !== expected) { await res.body?.cancel(); throw new Error(path.split('?')[0] + ' HTTP ' + res.status + ' expected ' + expected); }
  return res;
}
async function json(path, expected, options = {}) { return (await request(path, expected, options)).json(); }
async function expectHealth(phase) {
  const h = await json('/api/health', 200);
  check(h.ok === true && h.app === '4ccounting' && h.cloverAppId === 'VQTZE8C31D8MW' &&
    h.storage === 'ok' && h.storageMode === 'postgres' && h.commit === builtSha &&
    Array.isArray(h.missing) && h.missing.length === 0 && h.suite === 'connected', phase + ': health, identity, source SHA, postgres and simulated config');
}
async function publicRoutes() {
  const publicPages = [
    ['/', '4CCOUNTING by TAKATAK'],
    ['/legal/confidentialite', 'Politique de confidentialité de 4CCOUNTING'],
    ['/legal/conditions', 'Conditions d’utilisation de 4CCOUNTING'],
    ['/legal/privacy', '4CCOUNTING privacy policy'],
    ['/legal/terms', '4CCOUNTING terms of use'],
  ];
  for (const [path, heading] of publicPages) {
    const res = await request(path, 200);
    const body = await res.text();
    check(body.includes(heading) && res.headers.get('x-content-type-options') === 'nosniff', 'GET ' + path + ': real page and response header');
  }
  const notFound = await request('/legal/missing', 404); await notFound.body?.cancel();
  check(true, 'GET /legal/missing: 404');
  for (const path of ['/api/reports', '/api/reports/csv', '/api/reports/journal', '/api/reconciliation/settlements', '/api/account/export']) {
    const body = await json(path, 401);
    check(body.ok === false, 'GET ' + path + ': no-session 401');
  }
}
async function seedMerchant(mid) {
  const now = new Date().toISOString();
  const data = { merchantId: mid, name: 'Synthetic merchant', accessToken: sealedToken(), accessTokenExpiration: null,
    refreshToken: null, refreshTokenExpiration: null, installedAt: now, refreshedAt: now,
    billing: { status: 'ACTIVE', plan: 'VIP', inTrial: false, checkedAt: now }, status: 'active' };
  await query(sourceDb, 'INSERT INTO app_docs (collection,id,merchant_id,at,data) VALUES ($1,$2,$2,$3,$4)',
    ['_merchants', mid, now, JSON.stringify(data)]);
}
const createOrder = (mid, total, id) => ({ id, source: 'foodhub', type: 'order.created', createdAt: first,
  data: { order: { orderId: 'SMOKEORDER1', cloverMerchantId: mid, channel: 'delivery', status: 'created', total, tax: 3.25, tip: 2, placedAt } } });
const statusEvent = { id: 'smoke-order-status', source: 'foodhub', type: 'order.status_changed', createdAt: later,
  data: { order: { orderId: 'SMOKEORDER1', cloverMerchantId: synthetic, status: 'completed' } } };
const giftEvent = { id: 'smoke-gift', source: 'rew4rd', type: 'app.event', createdAt: first,
  data: { type: 'rew4rd.card_issued', data: { merchantId: synthetic, amountCents: 750, customerRef: 'synthetic-not-for-storage' } } };
async function event(e, status, valid = true) {
  const body = JSON.stringify(e);
  const time = Math.floor(Date.now()/1000);
  const signature = 't=' + time + ',v1=' + createHmac('sha256', valid ? suiteKey : 'invalid-synthetic-signature').update(time + '.' + body).digest('hex');
  return json('/api/suite/events', status, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-takatak-signature': signature } });
}
const reportPath = '/api/reports?from=' + day;
const csvPath = '/api/reports/csv?from=' + day;
const journalPath = '/api/reports/journal?from=' + day;
async function verifyReport(phase) {
  const report = await json(reportPath, 200, { headers: { cookie: cookie() } });
  const d = report.days?.[0];
  check(report.ok === true && report.days.length === 1 && d?.date === day && d.payments === 1 &&
    d.grossCents === 1250 && d.netSalesCents === 865 && d.gstCents === 50 && d.qstCents === 100 &&
    d.tipCents === 200 && d.refundsCents === 235 && d.received.card === 1215, phase + ': authenticated daily books');
  check(report.platforms?.length === 1 && report.platforms[0].orders === 1 && report.platforms[0].totalCents === 2495,
    phase + ': platform total and original local date');
  const second = await json(reportPath, 200, { headers: { cookie: cookie(other) } });
  check(second.days?.[0]?.grossCents === 0 && second.platforms?.length === 1 && second.platforms[0].totalCents === 4010,
    phase + ': independent merchant scope');
  const csv = await request(csvPath, 200, { headers: { cookie: cookie() } });
  check(csv.headers.get('content-type')?.includes('text/csv') &&
    (await csv.text()).includes('2026-11-01,1,12.50,8.65,0.50,1.00,0.00,2.00,2.35,no,12.50'),
    phase + ': exact sales CSV');
  const journal = await request(journalPath, 200, { headers: { cookie: cookie() } });
  const rows = (await journal.text()).trim().split('\n').slice(1);
  const integer = x => x === '' ? 0 : Number(x.replace('.', ''));
  const balance = rows.reduce((sum, row) => {
    const [debit, credit] = row.split(',').slice(-2);
    return sum + integer(debit) - integer(credit);
  }, 0);
  check(rows.length === 5 && balance === 0 && rows.some(r => r.includes('CARD_RECEIVABLE') && r.endsWith(',12.15,')),
    phase + ': balanced VIP journal CSV');
  const refused = await json(reportPath, 403, { headers: { cookie: cookie(synthetic, 'employee') } });
  check(refused.ok === false, phase + ': employee denied reports');
}
const settlementPath = '/api/reconciliation/settlements';
const header = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids';
const statement = header + '\nSMOKEDEP,2026-11-01,CAD,1450,50,235,0,1165,' + paymentId;
async function upload(text, expected) {
  const form = new FormData();
  form.set('file', new Blob([text], { type: 'text/csv' }), 'synthetic.csv');
  return json(settlementPath, expected, { method: 'POST', body: form, headers: { cookie: cookie() } });
}
async function verifySettlement(phase) {
  const s = await json(settlementPath, 200, { headers: { cookie: cookie() } });
  check(s.settlements?.length === 1 && s.settlements[0].netCents === 1165 &&
    s.settlements[0].status === 'payments_matched', phase + ': verified statement persisted');
  const replay = await upload(statement, 200);
  check(replay.imported === 0 && replay.unchanged === 1, phase + ': idempotent statement reimport');
}
async function verifyExport(phase) {
  const res = await request('/api/account/export', 200, { headers: { cookie: cookie(synthetic, 'admin') } });
  const raw = await res.text();
  const e = JSON.parse(raw);
  check(e.records?.some(x => x.collection === 'gift_movements' && x.data.amountCents === 750) &&
    e.records?.some(x => x.collection === 'settlements' && x.data.netCents === 1165) &&
    !raw.includes(fixtureToken) && !raw.includes('enc:v1:') && !raw.includes('synthetic-not-for-storage') &&
    !e.records.some(x => x.collection === '_merchants'), phase + ': data export excludes synthetic token and cardholder reference');
}
async function snapshot(db) {
  const docs = (await query(db, 'SELECT collection,id,merchant_id,at::text,data::text,updated_at::text FROM app_docs ORDER BY collection,id')).rows;
  const kv = (await query(db, 'SELECT key,value::text,updated_at::text FROM app_kv ORDER BY key')).rows;
  const counts = {};
  for (const row of docs) counts[row.collection] = (counts[row.collection] ?? 0) + 1;
  return { hash: hash(JSON.stringify({ docs, kv })), docs: docs.length, keys: kv.length, counts };
}

try {
  await startApp(sourceDb);
  await expectHealth('Source');
  await publicRoutes();
  await seedMerchant(synthetic);
  await seedMerchant(other);

  check((await event(giftEvent, 401, false)).ok === false, 'Invalid local Suite signature refused');
  check((await event(createOrder(synthetic, '24.95', 'smoke-order-create'), 200)).ok === true, 'Signed local order accepted');
  check((await event(statusEvent, 200)).ok === true, 'Signed partial status accepted');
  check((await event(createOrder(other, '40.10', 'smoke-other-order'), 200)).ok === true, 'Second merchant order accepted');
  check((await event(giftEvent, 200)).ok === true, 'Signed local gift movement accepted');
  check((await event(giftEvent, 200)).duplicate === true, 'Duplicate event acknowledged without second movement');
  await verifyReport('Source');

  const beforeInvalid = providerCalls;
  check((await upload(statement.replace('1165', '1166'), 422)).ok === false &&
    providerCalls === beforeInvalid, 'Malformed statement refused before provider read');
  const imported = await upload(statement, 200);
  check(imported.imported === 1 && imported.unchanged === 0, 'Valid statement imported through real HTTP route');
  await verifySettlement('Source');
  await verifyExport('Source');

  await stopApp();
  const before = await snapshot(sourceDb);
  check(before.counts._merchants === 2 && before.counts.platform_orders === 2 && before.counts.gift_movements === 1 &&
    before.counts.settlements === 1 && before.counts.settlement_allocations === 1 && before.keys >= 4, 'Source fixture rows and receipts present');

  const archive = command('docker', ['exec', container, 'pg_dump', '-U', 'postgres', '--format=custom', '--no-owner', '--no-privileges', '--dbname=' + sourceDb]);
  check(archive.length > 0, 'Logical backup archive produced from isolated source database');
  const archiveSha = hash(archive);
  command('docker', ['exec', '-i', container, 'pg_restore', '-U', 'postgres', '--exit-on-error', '--no-owner', '--no-privileges', '--dbname=' + restoredDb], archive);
  const restored = await snapshot(restoredDb);
  check(restored.hash === before.hash && restored.docs === before.docs && restored.keys === before.keys, 'Restored database exact document and KV fingerprint');

  await startApp(restoredDb);
  await expectHealth('Restored');
  check((await event(giftEvent, 200)).duplicate === true, 'Restored receipt still prevents duplicate Suite movement');
  await verifyReport('Restored');
  await verifySettlement('Restored');
  await verifyExport('Restored');
  const after = await snapshot(restoredDb);
  check(after.counts.platform_orders === 2 && after.counts.gift_movements === 1 && after.counts.settlements === 1 &&
    after.counts.settlement_allocations === 1, 'Business document counts unchanged after restored replays');
  check(providerCalls > 0 && unexpectedProviderCalls === 0, 'All provider calls were expected read-only loopback requests');
  console.log(JSON.stringify({ receipt: 'standalone-postgres-restore', observedAtUTC: new Date().toISOString(), builtSha, builtTree,
    postgresVersion: version, checksPassed: checks.length, archiveSha256: archiveSha, source: before, restored,
    businessDocumentsAfterReplay: { platform_orders: after.counts.platform_orders, gift_movements: after.counts.gift_movements,
      settlements: after.counts.settlements, settlement_allocations: after.counts.settlement_allocations },
    providerReadCalls: providerCalls, externalProviderCalls: 0, scope: 'Synthetic GitHub Actions isolated runtime, not production' }));
} finally {
  await stopApp();
  await new Promise(yes => provider.close(yes));
}
