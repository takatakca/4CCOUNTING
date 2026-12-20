// Read-only public release gate. Never accepts an arbitrary host or credentials.
import { pathToFileURL } from 'node:url';

const origin = 'https://4ccounting.on2go.ca';
const paths = [
  ['/api/health', 200], ['/', 200], ['/legal/confidentialite', 200],
  ['/legal/conditions', 200], ['/legal/privacy', 200], ['/legal/terms', 200],
  ['/legal/missing', 404], ['/api/reports', 401], ['/api/reports/csv', 401],
  ['/api/reports/journal', 401], ['/api/reconciliation/settlements', 401],
  ['/api/account/export', 401],
];
const fullSha = /^[a-f0-9]{40}$/;

export async function verifyLive(expectedSha, request = fetch) {
  if (typeof expectedSha !== 'string' || !fullSha.test(expectedSha)) {
    throw new Error('A complete lowercase 40-character source SHA is required.');
  }
  const checks = [];
  for (const [path, expectedStatus] of paths) {
    const check = { path, expectedStatus, status: null, pass: false };
    try {
      const res = await request(origin + path, {
        method: 'GET', redirect: 'manual', credentials: 'omit', cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Accept: path === '/api/health' ? 'application/json' : '*/*' },
        signal: AbortSignal.timeout(10000),
      });
      check.status = res.status;
      if (res.status !== expectedStatus) check.reason = 'unexpected_status';
      else if (path === '/api/health') {
        const h = await res.json();
        check.servedSha = typeof h?.commit === 'string' && fullSha.test(h.commit) ? h.commit : null;
        check.pass = h?.app === '4ccounting' && h.cloverAppId === 'VQTZE8C31D8MW'
          && h.ok === true && h.storage === 'ok' && h.storageMode === 'postgres'
          && Array.isArray(h.missing) && h.missing.length === 0
          && check.servedSha === expectedSha && h.suite === 'connected';
        if (!check.pass) check.reason = 'health_contract_mismatch';
      } else if (expectedStatus === 200) {
        const html = await res.text();
        check.pass = /<title\b[^>]*>[^<]*4CCOUNTING/i.test(html);
        if (!check.pass) check.reason = 'wrong_page_identity';
      } else check.pass = true;
    } catch {
      // Do not print exception text or provider response bodies.
      check.reason = 'request_or_response_failed';
    }
    checks.push(check);
  }
  return { checkedAt: new Date().toISOString(), expectedSha, pass: checks.every(c => c.pass), checks,
    scope: 'Public HTTP gates only; no merchant, backup, Clover or Suite-delivery certification.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await verifyLive(process.argv[2]);
    console.log(JSON.stringify(result, null, 2));
    if (!result.pass) process.exitCode = 1;
  } catch {
    console.error('Usage: node scripts/verify-live.mjs <full-source-sha>');
    process.exitCode = 2;
  }
}
