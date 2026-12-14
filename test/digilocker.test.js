// ==================================================================
// DigiLocker: certificate XML, the OAuth callback, and the chat path (node:test).
//
// An Indian individual member can share their PAN and driving licence from DigiLocker instead of
// uploading photos. These tests pin:
//   - the certificate XML read into the OCR shape (PAN number, name, DD/MM/YYYY dob, DL address)
//   - the callback: unknown/expired/declined states, no token ever stored, a second hit is a no-op
//   - the chat: offered only to Indian individuals at the PAN step, DigiLocker's documents answer
//     the PAN and permanent address proof steps, "upload myself" is remembered
//
// Repositories, the provider and the flow client are stubbed in memory - no DB, no network.
// Run: npm test
// ==================================================================
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.DIGILOCKER_ENABLED = 'true';
process.env.DIGILOCKER_PROVIDER = 'stub';

const { readPan, readDrivingLicence, toDdMmYyyy } = await import('../src/modules/digilocker/services/certificateXml.js');
const { STUB_PAN_XML, STUB_DL_XML } = await import('../src/modules/digilocker/services/provider/stubDigilockerProvider.js');
const { hmacMatches } = await import('../src/modules/digilocker/services/provider/httpDigilockerProvider.js');
const { digilockerService, digilockerProvider, codeChallengeFor, DIGILOCKER_STATUS } = await import('../src/modules/digilocker/services/digilocker.service.js');
const { digilockerRepository } = await import('../src/modules/digilocker/repositories/digilocker.repository.js');
const { userRepository } = await import('../src/modules/user/repositories/user.repository.js');
const { typebotClient } = await import('../src/modules/conversation/services/typebot/typebotClient.js');
const { typebotSessionStore } = await import('../src/modules/conversation/services/typebot/typebotSessionStore.js');
const { conversationJournalService, REPLAY_STOP } = await import('../src/modules/conversation/services/conversationJournal.service.js');
const { workLinkService } = await import('../src/modules/work/services/workLink.service.js');
const { registrationService } = await import('../src/modules/registration/services/registration.service.js');
const { handle } = await import('../src/modules/conversation/engines/registrationEngine.js');

// --- Certificate XML ----------------------------------------------------------

test('a PAN certificate reads into the OCR shape', () => {
  assert.deepEqual(readPan(STUB_PAN_XML), {
    documentType: 'PAN', pan: 'ABCDE1234F', name: 'UDAY RAJKUMAR SINGH', dob: '22/02/1999', gender: 'M', isValid: true,
  });
});

test('a driving licence certificate carries its address and pincode', () => {
  const dl = readDrivingLicence(STUB_DL_XML);
  assert.equal(dl.drivingLicence, 'MH01 20190012345');
  assert.equal(dl.address, 'Flat 12, Shanti Niwas, MG Road, Andheri East, Mumbai, Maharashtra, 400069');
  assert.equal(dl.pincode, '400069');
  assert.equal(dl.validTill, '21/02/2039');
  assert.equal(dl.isValid, true);
});

test('a pincode already written in an address line is not repeated at the end', () => {
  const xml = (address) => `<Certificate type="DRVLC" number="MH02 20210022782"><IssuedTo><Person name="UDAY R SINGH"><Address ${address}/></Person></IssuedTo></Certificate>`;

  const withPinAttr = readDrivingLicence(xml('line1="HANUMAN CHAWL" line2="KANDIVALI EAST 400101" district="MUMBAI SUBURBAN" pin="400101"'));
  assert.equal(withPinAttr.address, 'HANUMAN CHAWL, KANDIVALI EAST 400101, MUMBAI SUBURBAN');
  assert.equal(withPinAttr.pincode, '400101');

  // No pin attribute: the pincode is read from the address, and a bare repeat of it is dropped.
  const noPinAttr = readDrivingLicence(xml('line1="HANUMAN CHAWL" line2="KANDIVALI EAST 400101" district="MH" state="400101"'));
  assert.equal(noPinAttr.address, 'HANUMAN CHAWL, KANDIVALI EAST 400101, MH');
  assert.equal(noPinAttr.pincode, '400101');
});

test('a licence whose Person address is empty still gives the address from elsewhere in IssuedTo', () => {
  const xml = (issuedTo) => `<Certificate type="DRVLC" number="KA01 20200001234"><IssuedBy><Organization name="RTO"><Address line1="RTO OFFICE" pin="560001"/></Organization></IssuedBy><IssuedTo>${issuedTo}</IssuedTo></Certificate>`;

  // Empty <Person><Address>, the permanent address on a second element: never the issuer's own address.
  const second = readDrivingLicence(xml(
    '<Person name="A"><Address type="present" line1="" pin=""/></Person><Address type="present" line1="2 MG ROAD" pin="560002"/><Address type="permanent" line1="1 HILL ROAD" vtc="MYSURU" pin="570001"/>',
  ));
  assert.equal(second.address, '1 HILL ROAD, MYSURU, 570001');
  assert.equal(second.pincode, '570001');

  // Only the Person's own address attribute.
  const inline = readDrivingLicence(xml('<Person name="A" address="12 LAKE VIEW, PUNE 411001"><Address line1=""/></Person>'));
  assert.equal(inline.address, '12 LAKE VIEW, PUNE 411001');
  assert.equal(inline.pincode, '411001');

  // Nothing anywhere: no address.
  assert.equal(readDrivingLicence(xml('<Person name="A"><Address line1=""/></Person>')).address, undefined);
});

test('dates in every DigiLocker spelling come out as DD/MM/YYYY', () => {
  assert.equal(toDdMmYyyy('22-02-1999'), '22/02/1999');
  assert.equal(toDdMmYyyy('1999-02-22'), '22/02/1999');
  assert.equal(toDdMmYyyy('22021999'), '22/02/1999');
  assert.equal(toDdMmYyyy('not a date'), undefined);
});

test('a certificate with no document number is not valid', () => {
  assert.equal(readPan('<Certificate><IssuedTo><Person name="X"/></IssuedTo></Certificate>').isValid, false);
});

test('the integrity check accepts DigiLocker\'s hmac and refuses anything else', () => {
  const body = Buffer.from('<Certificate number="ABCDE1234F"/>');
  const good = crypto.createHmac('sha256', 'secret').update(body).digest('base64');
  assert.equal(hmacMatches(body, good, 'secret'), true);
  assert.equal(hmacMatches(body, good, 'other-secret'), false);
  assert.equal(hmacMatches(body, null, 'secret'), false);
});

test('the PKCE challenge is the base64url SHA-256 of the verifier', () => {
  // RFC 7636 appendix B.
  assert.equal(codeChallengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

// --- Service: start and callback ---------------------------------------------

let rows;
let account;
let revoked;

beforeEach(() => {
  rows = [];
  revoked = [];
  account = { AccountId: 1n, AccountRegType: 'I' };
  userRepository.findById = async () => account;
  digilockerRepository.createAttempt = async ({ accountId, status, state, codeVerifier }) => {
    const row = { DigiLockerRowId: BigInt(rows.length + 1), AccountId: BigInt(accountId), Status: status, State: state, CodeVerifier: codeVerifier, CreateDate: new Date() };
    rows.push(row);
    return row;
  };
  digilockerRepository.updateAttempt = async (id, data) => Object.assign(rows.find((r) => r.DigiLockerRowId === BigInt(id)), data);
  digilockerRepository.findByState = async (state) => rows.find((r) => r.State === state) ?? null;
  digilockerRepository.findLatest = async () => rows.at(-1) ?? null;
  digilockerProvider.revoke = async (token) => { revoked.push(token); };
});

async function startAttempt() {
  const { authUrl } = await digilockerService.start('1');
  return new URL(authUrl).searchParams.get('state');
}

test('start sends only an Indian individual to DigiLocker', async () => {
  const state = await startAttempt();
  assert.ok(state);
  assert.equal(rows[0].Status, DIGILOCKER_STATUS.INITIATED);
  assert.ok(rows[0].CodeVerifier.length >= 43);

  account = { AccountId: 1n, AccountRegType: 'NI' };
  await assert.rejects(digilockerService.start('1'), /Indian individual/);
});

test('a successful callback keeps what was read, never the token, and revokes it', async () => {
  const state = await startAttempt();
  const result = await digilockerService.handleCallback({ state, code: 'abc' });

  assert.equal(result, 'success');
  const row = rows[0];
  assert.equal(row.Status, DIGILOCKER_STATUS.COMPLETED);
  assert.equal(row.CodeVerifier, null);
  assert.ok(!row.ResultJson.includes('stub-abc'), 'the access token is not stored');
  const { documents } = JSON.parse(row.ResultJson);
  assert.equal(documents.PAN.extracted.pan, 'ABCDE1234F');
  assert.equal(documents.PAN.extracted.source, 'DIGILOCKER');
  assert.equal(documents.DRIVING_LICENCE.extracted.pincode, '400069');
  assert.equal(documents.PAN.fileUrl, null, 'no file kept unless IPRS asks for copies');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(revoked, ['stub-abc']);
});

test('a locker whose documents cannot be read is a failure the member can retry', async () => {
  const state = await startAttempt();
  const original = digilockerProvider.getXml;
  digilockerProvider.getXml = async () => { throw new Error('refused'); };
  try {
    assert.equal(await digilockerService.handleCallback({ state, code: 'abc' }), 'failed');
    assert.equal(rows[0].Status, DIGILOCKER_STATUS.FAILED);
    assert.deepEqual(JSON.parse(rows[0].ResultJson).failed, ['PANCR', 'DRVLC']);
  } finally {
    digilockerProvider.getXml = original;
  }
});

test('a callback for an unknown state is ignored', async () => {
  assert.equal(await digilockerService.handleCallback({ state: 'nope', code: 'abc' }), 'failed');
});

test('declining on DigiLocker is recorded as cancelled', async () => {
  const state = await startAttempt();
  assert.equal(await digilockerService.handleCallback({ state, error: 'access_denied' }), 'cancelled');
  assert.equal(rows[0].Status, DIGILOCKER_STATUS.CANCELLED);
});

test('a link older than the attempt window fails', async () => {
  const state = await startAttempt();
  rows[0].CreateDate = new Date(Date.now() - 60 * 60 * 1000);
  assert.equal(await digilockerService.handleCallback({ state, code: 'abc' }), 'failed');
});

test('opening the same callback twice does not run it twice', async () => {
  const state = await startAttempt();
  await digilockerService.handleCallback({ state, code: 'abc' });
  let exchanged = false;
  const original = digilockerProvider.exchangeCode;
  digilockerProvider.exchangeCode = async (...a) => { exchanged = true; return original(...a); };
  assert.equal(await digilockerService.handleCallback({ state, code: 'abc' }), 'success');
  assert.equal(exchanged, false);
  digilockerProvider.exchangeCode = original;
});

// --- Chat --------------------------------------------------------------------

const USER = '777001';
const ASK = { id: 'ask', type: 'text input', options: {} };
const PAN_UPLOAD = { id: 'pan-block', type: 'file input', options: { variableId: 'vv1cibnnnutoy8v7ozdv6a908' } };
const ADDRESS_TYPE = {
  id: 'addr-type', type: 'choice input', options: { variableId: 'vwtm9i19qrzl3dxjzifdw6xnp' },
  items: [{ id: 'a', content: 'Passport' }, { id: 'b', content: 'Driving Licence' }],
};
const ADDRESS_UPLOAD = { id: 'addr-up', type: 'file input', options: { variableId: 'vxcy6e9zfnimssygpdw7v4wen' } };
const BANK_UPLOAD = { id: 'bank', type: 'file input', options: { variableId: 'vxg8lzdsba57yiybss83cv307' } };
const NEXT = { ask: PAN_UPLOAD, 'pan-block': ADDRESS_TYPE, 'addr-type': ADDRESS_UPLOAD, 'addr-up': BANK_UPLOAD };

let relayed;
let saved;
let chatState;
let declined;

function onStep(input) {
  typebotSessionStore.set(USER, { sessionId: 's1', input });
}

beforeEach(() => {
  relayed = [];
  saved = [];
  declined = 0;
  chatState = { eligible: true, status: null, documents: {} };
  typebotSessionStore.clear(USER);
  typebotClient.continueChat = async ({ message }) => {
    const current = typebotSessionStore.get(USER).input;
    relayed.push({ at: current.id, ...message });
    return { messages: [{ id: `msg-${current.id}`, type: 'text', content: { type: 'richText', richText: [] } }], input: NEXT[current.id] };
  };
  conversationJournalService.recordTurn = async () => null;
  registrationService.saveConversationField = async () => {};
  registrationService.saveDigiLockerDocument = async (userId, details) => { saved.push(details); };
  digilockerService.chatState = async () => chatState;
  digilockerService.recordDeclined = async () => { declined += 1; };
});

test('reaching the PAN upload offers DigiLocker instead of the upload box', async () => {
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });
  assert.equal(out.input.id, 'digilocker-choice');
  assert.equal(out.digilockerConnect, false);
  assert.equal(typebotSessionStore.get(USER).input.id, 'pan-block', 'the flow is still on the PAN question');
});

test('choosing DigiLocker asks the frontend to open it', async () => {
  onStep(ASK);
  await handle({ userId: USER, token: 't', message: 'hello' });
  const out = await handle({ userId: USER, token: 't', message: 'Verify with DigiLocker' });
  assert.equal(out.digilockerConnect, true);
  assert.equal(relayed.length, 1, 'nothing sent to the flow');
});

test('choosing to upload is remembered and shows the PAN upload', async () => {
  onStep(ASK);
  await handle({ userId: USER, token: 't', message: 'hello' });
  const out = await handle({ userId: USER, token: 't', message: 'Upload documents myself' });
  assert.equal(declined, 1);
  assert.equal(out.input.id, 'pan-block');
});

test('after DigiLocker, the PAN and the driving licence answer their steps on their own', async () => {
  chatState = {
    eligible: true,
    status: DIGILOCKER_STATUS.COMPLETED,
    documents: {
      PAN: { uri: 'in.gov.pan-PANCR-ABCDE1234F', fileUrl: null, extracted: { ...readPan(STUB_PAN_XML), source: 'DIGILOCKER' } },
      DRIVING_LICENCE: { uri: 'in.gov.transport-DRVLC-1', fileUrl: null, extracted: { ...readDrivingLicence(STUB_DL_XML), source: 'DIGILOCKER' } },
    },
  };
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });

  assert.equal(out.input.id, 'bank', 'lands on the bank passbook, which DigiLocker does not have');
  assert.deepEqual(saved.map((s) => [s.docType, s.ocrDocType, s.documentUrl]), [
    ['PAN', 'PAN', 'digilocker://in.gov.pan-PANCR-ABCDE1234F'],
    ['PERMANENT_ADDRESS_PROOF', 'DRIVING_LICENCE', 'digilocker://in.gov.transport-DRVLC-1'],
  ]);
  assert.deepEqual(relayed.map((r) => [r.at, r.text]), [
    ['ask', 'hello'],
    ['pan-block', 'digilocker://in.gov.pan-PANCR-ABCDE1234F'],
    ['addr-type', 'Driving Licence'],
    ['addr-up', 'digilocker://in.gov.transport-DRVLC-1'],
  ]);
  assert.ok(out.messages.some((m) => m.id === 'digilocker-document-intro'));
});

test('a DigiLocker without a driving licence leaves the address proof to the member', async () => {
  chatState = {
    eligible: true,
    status: DIGILOCKER_STATUS.COMPLETED,
    documents: { PAN: { uri: 'in.gov.pan-PANCR-ABCDE1234F', fileUrl: null, extracted: { ...readPan(STUB_PAN_XML), source: 'DIGILOCKER' } } },
  };
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });
  assert.equal(out.input.id, 'addr-type');
  assert.equal(saved.length, 1);
  assert.ok(!out.messages.some((m) => m.id.startsWith('digilocker-dl-')), 'nothing to explain: no licence was shared');
});

const PAN_ONLY = { PAN: { uri: 'in.gov.pan-PANCR-ABCDE1234F', fileUrl: null, extracted: { ...readPan(STUB_PAN_XML), source: 'DIGILOCKER' } } };

test('a driving licence DigiLocker could not read is explained at the address proof', async () => {
  chatState = { eligible: true, status: DIGILOCKER_STATUS.COMPLETED, documents: PAN_ONLY, failed: ['DRVLC'] };
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });
  assert.equal(out.input.id, 'addr-type', 'the member chooses the address proof as usual');
  assert.ok(out.messages.some((m) => m.id === 'digilocker-dl-read-failed'));
});

test('a driving licence without an address is explained, and not used as the address proof', async () => {
  const { address, pincode, ...noAddress } = readDrivingLicence(STUB_DL_XML);
  chatState = {
    eligible: true,
    status: DIGILOCKER_STATUS.COMPLETED,
    documents: { ...PAN_ONLY, DRIVING_LICENCE: { uri: 'in.gov.transport-DRVLC-1', fileUrl: null, extracted: { ...noAddress, source: 'DIGILOCKER' } } },
  };
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });
  assert.equal(out.input.id, 'addr-type');
  assert.equal(saved.length, 1, 'only the PAN');
  assert.ok(out.messages.some((m) => m.id === 'digilocker-dl-no-address'));
});

test('back from DigiLocker, the resumed conversation keeps its history after DigiLocker answers', async () => {
  const original = {
    loadJournal: conversationJournalService.loadJournal,
    replayJournal: conversationJournalService.replayJournal,
    startChat: typebotClient.startChat,
    getWorkLinks: workLinkService.getWorkLinks,
  };
  const history = [
    { sender: 'bot', id: 'h1', type: 'text', content: { type: 'richText', richText: [] } },
    { sender: 'user', text: 'hello' },
  ];
  try {
    conversationJournalService.loadJournal = async () => [{ blockId: 'ask', answer: 'hello' }];
    conversationJournalService.replayJournal = async () => ({
      response: { input: PAN_UPLOAD, messages: [] }, replayed: 1, askedInputs: [ASK], stop: REPLAY_STOP.COMPLETE, transcript: history,
    });
    typebotClient.startChat = async () => ({ sessionId: 's1', input: ASK, messages: [] });
    workLinkService.getWorkLinks = async () => [];
    chatState = {
      eligible: true,
      status: DIGILOCKER_STATUS.COMPLETED,
      documents: {
        ...PAN_ONLY,
        DRIVING_LICENCE: { uri: 'in.gov.transport-DRVLC-1', fileUrl: null, extracted: { ...readDrivingLicence(STUB_DL_XML), source: 'DIGILOCKER' } },
      },
    };

    // What the frontend sends after the return page: the answer to "continue or start over?".
    typebotSessionStore.set(USER, { pendingResumeChoice: true });
    const out = await handle({ userId: USER, token: 't', message: 'Continue where I left off' });

    assert.equal(out.input.id, 'bank', 'DigiLocker answered the PAN and the address proof');
    assert.deepEqual(out.history, history, 'the conversation so far is still drawn');
  } finally {
    Object.assign(conversationJournalService, { loadJournal: original.loadJournal, replayJournal: original.replayJournal });
    typebotClient.startChat = original.startChat;
    workLinkService.getWorkLinks = original.getWorkLinks;
  }
});

test('members who cannot use DigiLocker see the upload as before', async () => {
  chatState = { eligible: false };
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });
  assert.equal(out.input.id, 'pan-block');
});

test('after "upload myself", the PAN step is never offered DigiLocker again', async () => {
  chatState = { eligible: true, status: DIGILOCKER_STATUS.DECLINED, documents: {} };
  onStep(ASK);
  const out = await handle({ userId: USER, token: 't', message: 'hello' });
  assert.equal(out.input.id, 'pan-block');
});
