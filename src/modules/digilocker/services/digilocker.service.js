// ==================================================================
// DigiLocker: an Indian individual member shares their PAN and driving licence from DigiLocker
// instead of uploading photos for OCR.
//
//   start()          POST /digilocker/start   - PKCE + state, row INITIATED, DigiLocker's URL back
//   handleCallback() GET  /digilocker/callback - DigiLocker sends the browser back with code+state:
//                    token, read the shared documents, keep what was read, revoke the token
//   chatState()      what the chat needs: is the member eligible, and what did DigiLocker give
//
// The callback is never taken as proof on its own (same rule as the e-sign return): the documents
// are always fetched server to server with a token only this server can get. DigiLocker's token is
// used within the callback and revoked; it is never stored.
//
// Saving the documents onto the registration is the chat's job (digilockerGate in
// registrationEngine.js), at the step that asks for each one - so the flow, the journal and resume
// see the same thing an upload would have produced.
// ==================================================================
import crypto from 'node:crypto';
import { env } from '../../../config/env.js';
import { badRequestError, forbiddenError, notFoundError } from '../../../shared/errors.js';
import { logger } from '../../../utils/logger.js';
import { userRepository } from '../../user/repositories/user.repository.js';
import { uploadStorage } from '../../conversation/services/flow/uploadStorage.js';
import { digilockerRepository } from '../repositories/digilocker.repository.js';
import { createDigilockerProvider } from './provider/digilockerProvider.factory.js';
import { READERS } from './certificateXml.js';

// Swappable in tests, like ocrProvider in registration.service.js.
export const digilockerProvider = createDigilockerProvider();

export const DIGILOCKER_STATUS = Object.freeze({
  INITIATED: 'INITIATED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
  DECLINED: 'DECLINED',
});

// What the frontend's result page is told (?status=...).
export const CALLBACK_RESULT = Object.freeze({ SUCCESS: 'success', CANCELLED: 'cancelled', FAILED: 'failed' });

// DigiLocker doctype -> this app's document type (the OCR types the rest of the app already knows).
export const DOCUMENT_TYPE_BY_DOCTYPE = Object.freeze({ PANCR: 'PAN', DRVLC: 'DRIVING_LICENCE' });

// Long enough for a DigiLocker sign-in with an OTP, short enough that a stale link is useless.
const ATTEMPT_TTL_MS = 15 * 60 * 1000;

export function isEligible(account) {
  return Boolean(env.DIGILOCKER_ENABLED && account && account.AccountRegType === 'I');
}

const base64url = (buffer) => buffer.toString('base64url');

export function codeChallengeFor(codeVerifier) {
  return base64url(crypto.createHash('sha256').update(codeVerifier).digest());
}

function parseResult(row) {
  if (!row?.ResultJson) return null;
  try {
    return JSON.parse(row.ResultJson);
  } catch {
    return null;
  }
}

async function start(userId) {
  if (!env.DIGILOCKER_ENABLED) throw badRequestError('DigiLocker is not available', { errorCode: 'DIGILOCKER_DISABLED' });
  const account = await userRepository.findById(userId);
  if (!account) throw notFoundError('User not found');
  if (!isEligible(account)) throw forbiddenError('DigiLocker is only offered to Indian individual members');

  // 64 characters from the PKCE alphabet (spec: 43-128), and an unguessable state.
  const codeVerifier = base64url(crypto.randomBytes(48));
  const state = base64url(crypto.randomBytes(24));
  await digilockerRepository.createAttempt({ accountId: userId, status: DIGILOCKER_STATUS.INITIATED, state, codeVerifier });

  return { authUrl: digilockerProvider.authorizeUrl({ state, codeChallenge: codeChallengeFor(codeVerifier) }) };
}

async function storeFile(token, item, documentType) {
  const { buffer, mimeType } = await digilockerProvider.getFile(token, item.uri);
  const extension = mimeType.includes('pdf') ? 'pdf' : mimeType.split('/').pop() || 'bin';
  const reserved = uploadStorage.reserve({ fileName: `${documentType.toLowerCase()}_digilocker.${extension}` });
  await uploadStorage.save({ presignedUrl: reserved.presignedUrl, fileBuffer: buffer });
  return reserved.fileUrl;
}

// Reads every shared document this app knows how to use. One document failing is not the whole
// attempt failing: the member uploads that one instead.
async function readDocuments(token) {
  const items = await digilockerProvider.listIssued(token);
  const documents = {};
  const failed = [];
  for (const [doctype, documentType] of Object.entries(DOCUMENT_TYPE_BY_DOCTYPE)) {
    const item = items.find((i) => String(i?.doctype ?? '').toUpperCase() === doctype);
    if (!item?.uri) continue;
    try {
      const extracted = READERS[doctype](await digilockerProvider.getXml(token, item.uri));
      if (!extracted.isValid) throw new Error('No document number in the certificate');
      const fileUrl = env.DIGILOCKER_STORE_FILES ? await storeFile(token, item, documentType) : null;
      documents[documentType] = {
        doctype,
        uri: item.uri,
        issuer: item.issuer ?? null,
        fileUrl,
        extracted: { ...extracted, source: 'DIGILOCKER', uri: item.uri, issuer: item.issuer ?? null },
      };
    } catch (err) {
      failed.push(doctype);
      logger.warn({ doctype, err }, 'Could not read a DigiLocker document, the member will upload it');
    }
  }
  return { documents, failed };
}

async function handleCallback({ state, code, error }) {
  if (!state) return CALLBACK_RESULT.FAILED;
  const row = await digilockerRepository.findByState(state);
  if (!row) {
    logger.warn('DigiLocker callback for an unknown state, ignored');
    return CALLBACK_RESULT.FAILED;
  }
  // A second hit on the same link (refresh, back button) just reports what already happened.
  if (row.Status !== DIGILOCKER_STATUS.INITIATED) {
    return row.Status === DIGILOCKER_STATUS.COMPLETED ? CALLBACK_RESULT.SUCCESS
      : row.Status === DIGILOCKER_STATUS.CANCELLED ? CALLBACK_RESULT.CANCELLED : CALLBACK_RESULT.FAILED;
  }

  const finish = (status, extra = {}) =>
    digilockerRepository.updateAttempt(row.DigiLockerRowId, { Status: status, CodeVerifier: null, ...extra });

  if (error) {
    await finish(DIGILOCKER_STATUS.CANCELLED, { ResultJson: JSON.stringify({ error: String(error).slice(0, 100) }) });
    return CALLBACK_RESULT.CANCELLED;
  }
  if (!code || Date.now() - new Date(row.CreateDate).getTime() > ATTEMPT_TTL_MS) {
    await finish(DIGILOCKER_STATUS.FAILED, { ResultJson: JSON.stringify({ error: code ? 'expired' : 'no_code' }) });
    return CALLBACK_RESULT.FAILED;
  }

  let token;
  try {
    token = await digilockerProvider.exchangeCode({ code: String(code), codeVerifier: row.CodeVerifier });
    const { documents, failed } = await readDocuments(token.access_token);
    // The locker had them but none could be read: a failure the member can retry, not "you have no PAN".
    if (!Object.keys(documents).length && failed.length) {
      logger.warn({ accountId: String(row.AccountId), failed }, 'No DigiLocker document could be read');
      await finish(DIGILOCKER_STATUS.FAILED, { ResultJson: JSON.stringify({ error: 'read_failed', failed }) });
      return CALLBACK_RESULT.FAILED;
    }
    await finish(DIGILOCKER_STATUS.COMPLETED, {
      DigiLockerId: token.digilockerid ? String(token.digilockerid).slice(0, 50) : null,
      Scope: token.scope ? String(token.scope).slice(0, 1000) : null,
      CompletedDate: new Date(),
      ResultJson: JSON.stringify({ documents, failed }),
    });
    logger.info({ accountId: String(row.AccountId), documents: Object.keys(documents), failed }, 'DigiLocker documents read');
    return CALLBACK_RESULT.SUCCESS;
  } catch (err) {
    logger.warn({ accountId: String(row.AccountId), err }, 'DigiLocker attempt failed');
    await finish(DIGILOCKER_STATUS.FAILED, { ResultJson: JSON.stringify({ error: err.errorCode ?? 'unexpected' }) });
    return CALLBACK_RESULT.FAILED;
  } finally {
    if (token?.access_token) {
      digilockerProvider.revoke(token.access_token).catch((err) => logger.warn({ err }, 'Could not revoke the DigiLocker token'));
    }
  }
}

async function recordDeclined(userId) {
  await digilockerRepository.createAttempt({ accountId: userId, status: DIGILOCKER_STATUS.DECLINED });
}

// For the chat: whether to offer DigiLocker, and what it gave. `documents` is keyed by this app's
// document type (PAN, DRIVING_LICENCE); `failed` lists the DigiLocker doctypes that were shared but
// could not be read (PANCR, DRVLC).
async function chatState(userId) {
  if (!env.DIGILOCKER_ENABLED) return { eligible: false };
  const account = await userRepository.findById(userId);
  if (!isEligible(account)) return { eligible: false };
  const row = await digilockerRepository.findLatest(userId);
  const result = row?.Status === DIGILOCKER_STATUS.COMPLETED ? parseResult(row) : null;
  return {
    eligible: true,
    status: row?.Status ?? null,
    documents: result?.documents ?? {},
    failed: Array.isArray(result?.failed) ? result.failed : [],
  };
}

async function getStatus(userId) {
  const row = await digilockerRepository.findLatest(userId);
  const documents = row?.Status === DIGILOCKER_STATUS.COMPLETED ? Object.keys(parseResult(row)?.documents ?? {}) : [];
  return { status: row?.Status ?? null, documents };
}

export const digilockerService = { start, handleCallback, recordDeclined, chatState, getStatus };
