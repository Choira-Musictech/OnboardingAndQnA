// ==================================================================
// An address proof must show an address, and must not overwrite personal details (node:test).
//
// Reported live: a passport's front page uploaded as the permanent address proof was accepted -
// OCR found no address, so none was saved and the card just left the line out - and the same
// passport, someone else's, replaced the member's PAN date of birth and set their gender.
//
// Repository, OCR provider and env are stubbed in memory - no DB, no network.
// Run: npm test
// ==================================================================
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registrationService, ocrProvider } from '../src/modules/registration/services/registration.service.js';
import { registrationRepository } from '../src/modules/registration/repositories/registration.repository.js';
import { composeOcrMessage } from '../src/modules/translation/ocrMessages.js';
import { env } from '../src/config/env.js';

const USER = '55601';
const PAN_DOB = new Date(Date.UTC(1999, 1, 22));

const PASSPORT_FRONT = {
  surname: 'LATHIA',
  givenName: 'PRIYAL HITEN',
  passportNumber: 'W7228274',
  dateOfBirth: '09/09/2002',
  sex: 'F',
  nationality: 'INDIAN',
  address: null,
  isValid: true,
};
const PASSPORT_BACK = { ...PASSPORT_FRONT, address: '12 MG ROAD, MUMBAI, MAHARASHTRA 400001', pincode: '400001' };

let account;
let writes;
let rows;
let passport;

beforeEach(() => {
  account = { AccountId: BigInt(USER), AccountRegType: 'I', AccountName: 'UDAY SINGH', DOB: PAN_DOB, Gender: null, Nationality: null };
  writes = [];
  rows = [];
  passport = PASSPORT_FRONT;

  registrationRepository.findByAccountId = async () => ({ ...account });
  registrationRepository.findDocumentsByAccountId = async () => [];
  registrationRepository.update = async (_id, data) => {
    writes.push(data);
    Object.assign(account, data);
  };
  registrationRepository.upsertDocument = async (data) => {
    rows.push(data);
    return { AccountId: BigInt(USER), DocumentName: data.caption, DocumentCaption: data.documentUrl };
  };
  ocrProvider.extract = async () => ({ ...passport });
});

const upload = (slot) =>
  registrationService.saveDocument(USER, USER, slot, 'https://s3/passport.jpg', 'PASSPORT', { deferUntilConfirmed: true });

test('an address proof with no address is rejected, and nothing is saved on the account', async (t) => {
  if (!env.OCR_ENABLED) return t.skip('OCR_ENABLED is off');
  const result = await upload('PERMANENT_ADDRESS_PROOF');

  assert.equal(result.extracted, null);
  assert.equal(result.verified, false);
  assert.equal(result.failureOcr.code, 'ADDRESS_NOT_FOUND');
  assert.match(result.failureReason, /could not find an address/);
  assert.deepEqual(writes, []);
  assert.equal(rows.length, 1, 'the rejected attempt is recorded');
});

test('an address proof that shows an address is offered for confirmation and saves the address', async (t) => {
  if (!env.OCR_ENABLED) return t.skip('OCR_ENABLED is off');
  passport = PASSPORT_BACK;
  const result = await upload('CURRENT_ADDRESS_PROOF');
  assert.equal(result.extracted.address, PASSPORT_BACK.address);

  await registrationService.confirmDocument(USER, USER, {
    docType: 'CURRENT_ADDRESS_PROOF', documentUrl: 'https://s3/passport.jpg', ocrDocType: 'PASSPORT', extracted: result.extracted,
  });

  assert.equal(account.AccountAddress_PR, PASSPORT_BACK.address);
  assert.equal(account.Pincode_PR, '400001');
});

test('confirming an address proof leaves date of birth, gender and nationality alone', async (t) => {
  if (!env.OCR_ENABLED) return t.skip('OCR_ENABLED is off');
  passport = PASSPORT_BACK;
  const result = await upload('CURRENT_ADDRESS_PROOF');
  await registrationService.confirmDocument(USER, USER, {
    docType: 'CURRENT_ADDRESS_PROOF', documentUrl: 'https://s3/passport.jpg', ocrDocType: 'PASSPORT', extracted: result.extracted,
  });

  assert.equal(account.DOB.getTime(), PAN_DOB.getTime());
  assert.equal(account.Gender, null);
  assert.equal(account.Nationality, null);
});

test('a passport uploaded as the identity document still saves date of birth, gender and nationality', async (t) => {
  if (!env.OCR_ENABLED) return t.skip('OCR_ENABLED is off');
  const result = await upload('PASSPORT');
  assert.ok(result.extracted, 'an identity passport needs no address');

  await registrationService.confirmDocument(USER, USER, {
    docType: 'PASSPORT', documentUrl: 'https://s3/passport.jpg', extracted: result.extracted,
  });

  assert.equal(account.DOB.getTime(), Date.UTC(2002, 8, 9));
  assert.equal(account.Gender, 'F');
  assert.equal(account.Nationality, 'INDIAN');
});

test('the missing-address refusal is answered in each supported language', () => {
  const seen = new Set();
  for (const language of ['hi', 'mr', 'gu', 'bn', 'ur', 'ta', 'kn', 'te', 'or']) {
    const message = composeOcrMessage({ code: 'ADDRESS_NOT_FOUND', expectedDocument: 'PASSPORT' }, language);
    assert.ok(message && !/could not find/.test(message), `not translated for ${language}`);
    seen.add(message);
  }
  assert.equal(seen.size, 9);
});
