// The Mock chat agent: a fully OFFLINE interpreter over this lab's own check engine. It reads the
// visitor's message, maps it to one runCheck call (issuer + surface + break-it), and answers with
// what THIS lab's engine decided — the same verdict, stage and evidence labels the Run check button
// shows. No model is called; netguard stays at zero attempts (rule 1). The reply quotes the engine's
// own message and always labels where its wording came from, exactly like the result panel.
import { DATA, getIssuer, getSurface } from './data.js';
import { runCheck } from './check.js';

export const CHAT_LIMITS = Object.freeze({ messageChars: 2000, historyMessages: 40, historyBytes: 12000, toolCalls: 6, modelCalls: 8, timeoutMs: 30_000, resultChars: 8000 });

const MUTATION_ALIASES = [
  { re: /tamper|flip.*signat|signat.*char/, id: 'tampered-signature' },
  { re: /wrong[- ]?iss|not[- ]trusted.*iss|untrusted issuer/, id: 'wrong-iss' },
  { re: /trailing slash|extra slash/, id: 'iss-trailing-slash' },
  { re: /\bcase\b|upper[- ]?case|capital/, id: 'iss-case' },
  { re: /wrong[- ]?aud|other audience|different aud/, id: 'wrong-aud' },
  { re: /expired|in the past/, id: 'expired' },
  { re: /not[- ]?yet[- ]?valid|in the future|early/, id: 'not-yet-valid' },
  { re: /long[- ]?lifetime|too long|30 days/, id: 'long-lifetime' },
  { re: /no exp|missing exp/, id: 'missing-exp' },
  { re: /no iat|missing iat/, id: 'missing-iat' },
  { re: /wrong[- ]?sub|different subject|another subject/, id: 'wrong-sub' },
  { re: /missing.*claim|pinned claim|no claim/, id: 'missing-required-claim' },
  { re: /alg[- ]?none|no signature|unsigned/, id: 'alg-none' },
  { re: /hs256|hmac/, id: 'hs256' },
  { re: /jwe|encrypted|nested/, id: 'nested-jwe' },
  { re: /unknown[- ]?kid|rotated key|rogue key/, id: 'unknown-kid' },
  { re: /access_token|token type/, id: 'wrong-token-type' },
  { re: /not assigned|unassigned/, id: 'not-assigned' },
  { re: /disabled|switched off|kill switch/, id: 'disabled-identity' },
  { re: /wrong[- ]?typ|header typ/, id: 'wrong-typ' },
  { re: /wrong[- ]?resource|not listed/, id: 'wrong-resource' },
];

const SURFACE_ALIASES = [
  { re: /p1[- ]?exchange|pingone.*exchange|token exchange|surface a|surface a\b/i, id: 'p1-exchange' },
  { re: /p1az|authorize|external oauth|surface b/i, id: 'p1az-oauth' },
  { re: /privilege|federated identity|gateway|surface c/i, id: 'privilege-fi' },
  { re: /idjag|id-jag|pingfederate.*id|surface d/i, id: 'pf-idjag' },
];

export function interpret(message) {
  const m = String(message ?? '');
  const issuer = DATA.issuers.issuers.map(i => ({ id: i.id, name: i.name, at: m.toLowerCase().indexOf(i.id.toLowerCase()) })).filter(i => i.at >= 0).sort((a, b) => a.at - b.at)[0] || null;
  const surface = SURFACE_ALIASES.map(s => ({ id: s.id, at: (m.toLowerCase().match(s.re)?.index) ?? -1 })).filter(s => s.at >= 0).sort((a, b) => a.at - b.at)[0] || null;
  const mutation = MUTATION_ALIASES.find(a => a.re.test(m))?.id || 'none';
  return { issuer: issuer?.id ?? null, surface: surface?.id ?? null, mutation };
}

// The reply quotes the engine and labels the wording's source. No product text is paraphrased away
// from its label: a `docs` or `measured` message keeps its label, lab wording says lab wording.
function sentenceFor(r) {
  if (r.verdict === 'accepted') {
    return `Accepted on ${r.input.surface}: every check passed (real RS256 verification against this lab's key for ${r.input.issuer}).`;
  }
  const where = r.messageSource === 'lab wording' ? 'the lab\'s wording' : r.messageSource;
  return `Refused at the ${r.stage} check. The ${r.messageSource} text for this cause: "${r.message}" (source: ${where}).`;
}

export function mockTurn({ message, history } = {}, { now } = {}) {
  if (typeof message !== 'string') return { error: { status: 400, code: 'bad_message', message: 'message must be text.' } };
  if (message.length > CHAT_LIMITS.messageChars) return { error: { status: 400, code: 'bad_message', message: `A message longer than ${CHAT_LIMITS.messageChars} characters is refused.` } };
  const trimmed = message.trim();
  if (!trimmed) return { error: { status: 400, code: 'bad_message', message: 'The message is empty.' } };
  if (/^\s*(help|what can|how do|commands?)\b/i.test(trimmed)) {
    return { reply: [
      'I run this lab\'s checks for you — the same mint, checks and refusal texts the Run check button produces.',
      'Say: "run okta on the PingOne exchange", "run aws-sts on Privilege", "run eks on Authorize with a tampered signature", "run pf on ID-JAG", or "run github-actions on privilege-fi disabled".',
      `Valid issuers: ${DATA.issuers.issuers.map(i => i.id).join(', ')}. Surfaces: p1-exchange, p1az-oauth, privilege-fi, pf-idjag.`,
    ].join(' ') };
  }
  const plan = interpret(trimmed);
  if (!plan.issuer) return { reply: `I did not catch an issuer. Name one of: ${DATA.issuers.issuers.map(i => i.id).join(', ')} — for example "run okta on the PingOne exchange".` };
  if (!plan.surface) return { reply: `I did not catch a surface. Name one of: p1-exchange, p1az-oauth, privilege-fi, pf-idjag — or say "on Privilege", "on Authorize", "on token exchange", "on ID-JAG".` };
  if (!getIssuer(plan.issuer) || !getSurface(plan.surface)) return { reply: 'That combination does not exist in this lab. Check the matrix for valid pairings.' };
  const r = runCheck({ issuer: plan.issuer, surface: plan.surface, mutation: plan.mutation }, { now });
  return {
    reply: sentenceFor(r),
    run: {
      issuer: r.input.issuer, surface: r.input.surface, mutation: r.input.mutation,
      verdict: r.verdict, stage: r.stage, message: r.message, messageSource: r.messageSource,
      checks: r.checks, claims: r.claims, cell: r.cell ? { status: r.cell.status, evidence: r.cell.evidence, source: r.cell.source } : null,
    },
  };
}
