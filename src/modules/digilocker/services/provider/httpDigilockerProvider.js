// ==================================================================
// The real DigiLocker Requester API (spec v1.12, base DIGILOCKER_BASE_URL):
//   GET  /1/authorize            consent page (browser), OAuth code flow + PKCE (S256)
//   POST /2/token                code -> access token (the /1 version refuses clients with the openid scope)
//   GET  /2/files/issued         the documents the member shared
//   GET  /1/xml/{uri}            a document's data as XML
//   GET  /1/file/{uri}           the document itself (PDF)
//   POST /1/revoke               ends the token once the documents are read
// Every file and XML response carries an `hmac` header: base64 HMAC-SHA256 of the body, keyed
// with the client secret. A body that does not match is refused.
// ==================================================================
import crypto from 'node:crypto';
import { appError } from '../../../../shared/errors.js';
import { env } from '../../../../config/env.js';
import { logger } from '../../../../utils/logger.js';

function credentials() {
  if (!env.DIGILOCKER_CLIENT_ID || !env.DIGILOCKER_CLIENT_SECRET) {
    throw appError('DigiLocker is not configured', { errorCode: 'DIGILOCKER_NOT_CONFIGURED' });
  }
  return { clientId: env.DIGILOCKER_CLIENT_ID, clientSecret: env.DIGILOCKER_CLIENT_SECRET };
}

const base = () => env.DIGILOCKER_BASE_URL.replace(/\/+$/, '');

export function hmacMatches(buffer, header, secret) {
  if (!header) return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(buffer).digest('base64'));
  const given = Buffer.from(String(header).trim());
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

async function call(path, { method = 'GET', headers = {}, body, stage }) {
  const startedAt = Date.now();
  let response;
  try {
    response = await fetch(`${base()}${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(env.DIGILOCKER_REQUEST_TIMEOUT_MS),
    });
  } catch (cause) {
    logger.warn({ stage, durationMs: Date.now() - startedAt, reason: cause?.cause?.code ?? cause?.name }, 'DigiLocker unreachable');
    throw appError('DigiLocker unreachable', { errorCode: 'DIGILOCKER_UNREACHABLE', details: { stage }, cause });
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    logger.warn({ stage, status: response.status, error: error?.error, durationMs: Date.now() - startedAt }, 'DigiLocker refused the request');
    throw appError(error?.error_description ?? `DigiLocker request failed with status ${response.status}`, {
      statusCode: 502,
      errorCode: 'DIGILOCKER_REQUEST_FAILED',
      details: { stage, status: response.status, error: error?.error ?? null },
    });
  }
  logger.info({ stage, status: response.status, durationMs: Date.now() - startedAt }, 'DigiLocker call succeeded');
  return response;
}

async function verifiedBody(response, stage) {
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!hmacMatches(buffer, response.headers.get('hmac'), credentials().clientSecret)) {
    throw appError('DigiLocker document failed its integrity check', { errorCode: 'DIGILOCKER_HMAC_MISMATCH', details: { stage } });
  }
  return buffer;
}

export function createHttpDigilockerProvider() {
  function authorizeUrl({ state, codeChallenge }) {
    const url = new URL(`${base()}/1/authorize`);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: credentials().clientId,
      redirect_uri: env.DIGILOCKER_REDIRECT_URI,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      // Left out, DigiLocker grants only `openid`, which does not cover reading issued documents.
      // `openid` is on in our client config (the portal will not remove it), so the code goes to /2/token.
      scope: 'openid files.issueddocs',
      req_doctype: env.DIGILOCKER_REQ_DOCTYPES,
      purpose: 'kyc',
    }).toString();
    return url.toString();
  }

  async function exchangeCode({ code, codeVerifier }) {
    const { clientId, clientSecret } = credentials();
    const response = await call('/2/token', {
      method: 'POST',
      stage: 'token',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: env.DIGILOCKER_REDIRECT_URI,
        code_verifier: codeVerifier,
      }).toString(),
    });
    return response.json();
  }

  async function listIssued(accessToken) {
    const response = await call('/2/files/issued', { stage: 'issued', headers: { Authorization: `Bearer ${accessToken}` } });
    const body = await response.json();
    return Array.isArray(body?.items) ? body.items : [];
  }

  async function getXml(accessToken, uri) {
    const response = await call(`/1/xml/${encodeURIComponent(uri)}`, { stage: 'xml', headers: { Authorization: `Bearer ${accessToken}` } });
    return (await verifiedBody(response, 'xml')).toString('utf8');
  }

  async function getFile(accessToken, uri) {
    const response = await call(`/1/file/${encodeURIComponent(uri)}`, { stage: 'file', headers: { Authorization: `Bearer ${accessToken}` } });
    return { buffer: await verifiedBody(response, 'file'), mimeType: response.headers.get('content-type') ?? 'application/pdf' };
  }

  async function revoke(accessToken) {
    const { clientId, clientSecret } = credentials();
    await call('/1/revoke', {
      method: 'POST',
      stage: 'revoke',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ token: accessToken, token_type_hint: 'access_token' }).toString(),
    });
  }

  return { authorizeUrl, exchangeCode, listIssued, getXml, getFile, revoke };
}
