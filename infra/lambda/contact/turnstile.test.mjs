// Run: node --test infra/lambda/contact/*.test.mjs
// Cloudflare's siteverify is mocked: no network, no keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTurnstile, SITEVERIFY_URL } from './turnstile.mjs';

const REAL = 'real-looking-secret-0123456789';
const TEST_PASS = '1x0000000000000000000000000000000AA'; // Cloudflare's always-pass dummy secret
const answer = (body, init = {}) => async (url, opts) => {
  answer.last = { url, opts };
  return new Response(JSON.stringify(body), { status: 200, ...init });
};

test('passes with a good token from haki.tools', async () => {
  const fetchImpl = answer({ success: true, hostname: 'haki.tools', action: 'contact' });
  assert.equal(await verifyTurnstile({ token: 'tok', secret: REAL, fetchImpl }), 'ok');
  assert.equal(answer.last.url, SITEVERIFY_URL);
  const sent = answer.last.opts.body;
  assert.equal(sent.get('secret'), REAL);
  assert.equal(sent.get('response'), 'tok');
});

test('www.haki.tools is allowed too', async () => {
  const fetchImpl = answer({ success: true, hostname: 'www.haki.tools' });
  assert.equal(await verifyTurnstile({ token: 'tok', secret: REAL, fetchImpl }), 'ok');
});

test('a token solved on another site is rejected', async () => {
  const fetchImpl = answer({ success: true, hostname: 'evil.example', action: 'contact' });
  assert.equal(await verifyTurnstile({ token: 'tok', secret: REAL, fetchImpl }), 'failed:hostname');
});

test('a token for another action is rejected', async () => {
  const fetchImpl = answer({ success: true, hostname: 'haki.tools', action: 'login' });
  assert.equal(await verifyTurnstile({ token: 'tok', secret: REAL, fetchImpl }), 'failed:action');
});

test('Cloudflare saying no is a failure, with its reason', async () => {
  const fetchImpl = answer({ success: false, 'error-codes': ['timeout-or-duplicate'] });
  assert.equal(await verifyTurnstile({ token: 'tok', secret: REAL, fetchImpl }), 'failed:timeout-or-duplicate');
});

test('no token is "missing" and Cloudflare is not called', async () => {
  let called = false;
  const fetchImpl = async () => ((called = true), new Response('{}'));
  assert.equal(await verifyTurnstile({ token: '  ', secret: REAL, fetchImpl }), 'missing');
  assert.equal(called, false);
});

test('an absurdly long token is rejected without a call', async () => {
  assert.equal(await verifyTurnstile({ token: 'x'.repeat(3000), secret: REAL, fetchImpl: () => assert.fail() }), 'failed:too-long');
});

test('no secret yet (placeholder or empty) switches the check off', async () => {
  for (const secret of ['unset', '', undefined])
    assert.equal(await verifyTurnstile({ token: '', secret, fetchImpl: () => assert.fail() }), 'off');
});

test('Cloudflare down or erroring fails open as "unavailable"', async () => {
  assert.equal(await verifyTurnstile({ token: 't', secret: REAL, fetchImpl: async () => { throw new Error('net'); } }), 'unavailable');
  assert.equal(await verifyTurnstile({ token: 't', secret: REAL, fetchImpl: answer({}, { status: 503 }) }), 'unavailable');
  assert.equal(await verifyTurnstile({ token: 't', secret: REAL, fetchImpl: async () => new Response('not json') }), 'unavailable');
});

test("Cloudflare's always-pass test secret works on localhost (dummy hostname)", async () => {
  const fetchImpl = answer({ success: true, hostname: 'example.com' });
  assert.equal(await verifyTurnstile({ token: 'XXXX.DUMMY.TOKEN.XXXX', secret: TEST_PASS, fetchImpl }), 'ok');
});

test('a wrong secret in SSM fails open as "misconfigured", not a silent drop', async () => {
  const fetchImpl = answer({ success: false, 'error-codes': ['invalid-input-secret'] });
  assert.equal(await verifyTurnstile({ token: 'tok', secret: REAL, fetchImpl }), 'misconfigured');
});
