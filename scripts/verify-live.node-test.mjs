import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyLive } from './verify-live.mjs';

const sha = 'a'.repeat(40);
const health = { app: '4ccounting', cloverAppId: 'VQTZE8C31D8MW', ok: true,
  storage: 'ok', storageMode: 'postgres', missing: [], commit: sha, suite: 'connected' };
const mock = (changes = {}, override = () => undefined) => async (url, opts) => {
  assert.equal(new URL(url).origin, 'https://4ccounting.on2go.ca');
  assert.equal(opts.method, 'GET');
  assert.equal(opts.redirect, 'manual');
  assert.equal(opts.credentials, 'omit');
  assert.equal(opts.cache, 'no-store');
  assert.equal(opts.headers.Authorization, undefined);
  const path = new URL(url).pathname;
  return override(path) ?? (path === '/api/health' ? Response.json({ ...health, ...changes })
    : path === '/legal/missing' ? new Response('', { status: 404 })
    : path.startsWith('/api/') ? new Response('', { status: 401 })
    : new Response('<title>4CCOUNTING by TAKATAK</title>'));
};

test('all 12 public gates pass with the expected application and full SHA', async () => {
  const r = await verifyLive(sha, mock());
  assert.equal(r.pass, true);
  assert.equal(r.checks.length, 12);
});
test('reject an abbreviated, malformed or absent expected SHA before any request', async () => {
  for (const invalid of [undefined, '', 'a'.repeat(8), 'x'.repeat(40), 'A'.repeat(40)]) {
    await assert.rejects(verifyLive(invalid, () => assert.fail('unexpected request')));
  }
});
for (const changes of [{ app: 'bmbd' }, { cloverAppId: 'wrong' }, { ok: 'true' }, { storage: 'down' },
  { storageMode: 'memory' }, { missing: ['CLOVER_CLIENT_SECRET'] }, { missing: null },
  { commit: 'b'.repeat(40) }, { commit: null }, { suite: 'off' }]) {
  test('reject health mismatch: ' + Object.keys(changes)[0] + ' ' + JSON.stringify(changes), async () => {
    const r = await verifyLive(sha, mock(changes));
    assert.equal(r.pass, false);
    assert.equal(r.checks[0].reason, 'health_contract_mismatch');
    assert.ok(!JSON.stringify(r).includes('CLOVER_CLIENT_SECRET'));
  });
}
test('reject gateway, redirect, wrong app title, open protected route and soft 404', async () => {
  for (const [path, response] of [
    ['/api/health', () => new Response('gateway', { status: 503 })],
    ['/', () => new Response(null, { status: 302, headers: { Location: 'https://other.example/' } })],
    ['/legal/privacy', () => new Response('<title>Different app</title>')],
    ['/api/account/export', () => new Response('private data')],
    ['/legal/missing', () => new Response('soft 404')],
  ]) {
    const r = await verifyLive(sha, mock({}, p => p === path ? response() : undefined));
    assert.equal(r.pass, false);
    assert.equal(r.checks.find(c => c.path === path).pass, false);
    assert.ok(!JSON.stringify(r).includes('private data'));
  }
});
test('malformed health or network failure never yields a pass or exposes the response/error', async () => {
  for (const fn of [mock({}, p => p === '/api/health' ? new Response('private data') : undefined),
    async () => { throw new Error('private data'); }]) {
    const r = await verifyLive(sha, fn);
    assert.equal(r.pass, false);
    assert.equal(r.checks[0].reason, 'request_or_response_failed');
    assert.ok(!JSON.stringify(r).includes('private data'));
  }
});
