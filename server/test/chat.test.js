// The chat route: the Mock interpreter is fully offline and drives the same engine as the Run check
// button; the Real agent is key-optional (503 without a key) and never leaks the key. The netguard
// stays at zero attempts in Mock even when the chat runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

const started = [];
async function start(env = {}) {
  const app = createApp({ env });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const handle = { base, close: () => new Promise((r) => { app.locals.health.stop(); server.close(r); }) };
  started.push(handle);
  return handle;
}
const post = async (base, path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

test.after(() => { for (const h of started) h.close(); });

test('mock chat: "run okta on the PingOne exchange" mints and checks like the button, and answers honestly', async () => {
  const { base } = await start();
  const chat = await post(base, '/api/chat', { message: 'run okta on the PingOne exchange' });
  assert.equal(chat.status, 200);
  assert.equal(chat.json.mode, 'mock');
  assert.match(chat.json.reply, /Accepted on p1-exchange/);
  assert.equal(chat.json.run.issuer, 'okta');
  assert.equal(chat.json.run.surface, 'p1-exchange');
  assert.equal(chat.json.run.verdict, 'accepted');
  const button = await post(base, '/api/check', { issuer: 'okta', surface: 'p1-exchange', mutation: 'none' });
  assert.equal(chat.json.run.verdict, button.json.verdict);
  assert.equal(chat.json.run.messageSource, button.json.messageSource);
});

test('mock chat: a refusal quotes the engine message and keeps its evidence label', async () => {
  const { base } = await start();
  // measured text on surface A: the chat quotes it with its label
  const chat = await post(base, '/api/chat', { message: 'run okta on the PingOne exchange with a tampered signature' });
  assert.equal(chat.json.run.verdict, 'refused');
  assert.equal(chat.json.run.stage, 'signature');
  assert.equal(chat.json.run.messageSource, 'measured');
  assert.match(chat.json.reply, /"JWT signature verification failed"/);
  assert.match(chat.json.reply, /source: measured/);
  // a fault whose product wording is not exact falls back to lab wording, honestly labelled (same as the button)
  const labWording = await post(base, '/api/chat', { message: 'run okta on token exchange with a trailing slash on the issuer' });
  assert.equal(labWording.json.run.messageSource, 'lab wording');
  assert.match(labWording.json.reply, /lab's wording/);
});

test('mock chat: alias phrasings and the aws-sts issuer work; "disabled" maps to its break-it', async () => {
  const { base } = await start();
  const aws = await post(base, '/api/chat', { message: 'run aws-sts on Privilege Federated Identity' });
  assert.equal(aws.json.run.issuer, 'aws-sts');
  assert.equal(aws.json.run.surface, 'privilege-fi');
  assert.equal(aws.json.run.verdict, 'accepted');
  const gone = await post(base, '/api/chat', { message: 'run github-actions on privilege-fi with the identity disabled' });
  assert.equal(gone.json.run.mutation, 'disabled-identity');
  assert.equal(gone.json.run.stage, 'identity');
});

test('mock chat: unknown issuer or surface answers helpfully, never a 500', async () => {
  const { base } = await start();
  const noIss = await post(base, '/api/chat', { message: 'run something on the gateway' });
  assert.equal(noIss.status, 200);
  assert.match(noIss.json.reply, /did not catch an issuer/);
  assert.ok(!noIss.json.run);
  const noSurf = await post(base, '/api/chat', { message: 'run okta somewhere' });
  assert.match(noSurf.json.reply, /did not catch a surface/);
  const help = await post(base, '/api/chat', { message: 'help' });
  assert.match(help.json.reply, /Valid issuers:/);
  assert.ok(!help.json.run);
});

test('mock chat is OFFLINE: netguard stays at zero attempts across turns', async () => {
  const { base } = await start();
  await post(base, '/api/chat', { message: 'run okta on the PingOne exchange' });
  await post(base, '/api/chat', { message: 'run aws-sts on Privilege' });
  await post(base, '/api/chat', { message: 'help' });
  const ng = await (await fetch(`${base}/api/netguard`)).json();
  assert.equal(ng.attempts, 0);
  assert.equal(ng.ok, true);
});

test('limits: a 5000-char message is refused 400; an empty one 400', async () => {
  const { base } = await start();
  const big = await post(base, '/api/chat', { message: 'x'.repeat(5000) });
  assert.equal(big.status, 400);
  assert.equal(big.json.error, 'bad_message');
  const empty = await post(base, '/api/chat', { message: '   ' });
  assert.equal(empty.status, 400);
});

test('real without a key: 503 agent_not_configured with the how-to; the key is never echoed', async () => {
  const { base } = await start({ TI_REAL_PROBE: '1' });
  const r = await post(base, '/api/mode', { source: 'real' });
  assert.equal(r.status, 200);
  const chat = await post(base, '/api/chat', { message: 'run okta on p1-exchange' });
  assert.equal(chat.status, 503);
  assert.equal(chat.json.error, 'agent_not_configured');
  assert.match(chat.json.message, /TI_ANTHROPIC_API_KEY/);
  const meta = await (await fetch(`${base}/api/chat/meta`)).json();
  assert.equal(meta.agent.configured, false);
  assert.ok(meta.agent.reason.includes('TI_ANTHROPIC_API_KEY'));
  assert.equal(meta.agent.model, null);
});

test('real with a key configured: meta reports configured + model, and never the key itself', async () => {
  const { base } = await start({ TI_REAL_PROBE: '1', TI_ANTHROPIC_API_KEY: 'sk-test-DO-NOT-LEAK' });
  const meta = await (await fetch(`${base}/api/chat/meta`)).json();
  assert.equal(meta.agent.configured, true);
  assert.equal(meta.agent.model, 'claude-sonnet-5-5');
  assert.equal(meta.agent.reason, null);
  assert.ok(!JSON.stringify(meta).includes('sk-test'));
});
