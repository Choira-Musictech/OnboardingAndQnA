import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMSIGNLOG_STORE,
  accountCodeFor,
  formatIstDateTime,
  fromEmSignLogRow,
  fromEmSignLogStatus,
  parseIstDateTime,
  toEmSignLogCreate,
  toEmSignLogStatus,
  toEmSignLogUpdate,
} from '../src/modules/esign/repositories/emSignLog.mapper.js';

test('dates are India-time text like IPRS writes them, whatever the server time zone', () => {
  // 09:35:01 UTC is 15:05:01 in India.
  assert.equal(formatIstDateTime(new Date('2026-12-09T09:35:01.900Z')), '2026-12-09 15:05:01');
  assert.equal(formatIstDateTime(new Date('2026-12-31T20:00:00Z')), '2027-01-01 01:30:00', 'rolls over the date');
  assert.equal(formatIstDateTime(new Date('nope')), null);
  assert.equal(formatIstDateTime(null), null);
});

test('India-time text reads back to the same moment; IPRS\'s "NULL" text and junk read as no date', () => {
  assert.equal(parseIstDateTime('2026-12-09 15:05:01').toISOString(), '2026-12-09T09:35:01.000Z');
  const now = new Date('2026-12-11T07:09:57.000Z');
  assert.equal(parseIstDateTime(formatIstDateTime(now)).getTime(), now.getTime());
  assert.equal(parseIstDateTime('NULL'), null);
  assert.equal(parseIstDateTime(''), null);
  assert.equal(parseIstDateTime(null), null);
});

test('status words follow IPRS: Pending, Completed, and emSigner\'s own word for a dead workflow', () => {
  assert.equal(toEmSignLogStatus('INITIATED'), 'Pending');
  assert.equal(toEmSignLogStatus('COMPLETED'), 'Completed');
  assert.equal(toEmSignLogStatus('FAILED', 'recalled'), 'Recalled');
  assert.equal(toEmSignLogStatus('FAILED', ' EXPIRED '), 'Expired');
  assert.equal(toEmSignLogStatus('FAILED'), 'Failed', 'a start that failed before emSigner answered');

  assert.equal(fromEmSignLogStatus('Pending'), 'INITIATED');
  assert.equal(fromEmSignLogStatus('completed'), 'COMPLETED');
  for (const word of ['Recalled', 'Superseded', 'Expired', 'Failed', null]) assert.equal(fromEmSignLogStatus(word), 'FAILED', word);
});

test('AccountCode is upper case like IPRS\'s, and made from the account id when App_Accounts has none', () => {
  assert.equal(accountCodeFor('c-25437', 25437), 'C-25437');
  assert.equal(accountCodeFor('  ', 25437), 'C-25437');
  assert.equal(accountCodeFor(null, 7n), 'C-7');
});

test('a new attempt fills the EmSignLog columns IPRS fills when sending a form to sign', () => {
  const row = toEmSignLogCreate({
    accountId: '157118',
    status: 'INITIATED',
    signer: { accountCode: 'c-23105', name: ' RUSHIKESH SHINDE ', email: 'rushikesh.shinde@iprs.org' },
    now: new Date('2026-12-09T07:47:11Z'),
  });
  assert.deepEqual(row, {
    AccountCode: 'C-23105',
    AccountID: 157118n,
    SignerName: 'RUSHIKESH SHINDE',
    SignerEmailID: 'rushikesh.shinde@iprs.org',
    Status: 'Pending',
    OriginalPdfPath: null,
    CreatedBy: 'RUSHIKESH SHINDE',
    CreatedDate: '2026-12-09 13:17:11',
  });
});

test('values longer than an EmSignLog column are cut to fit instead of failing the signing', () => {
  const email = `${'a'.repeat(60)}@example.com`;
  const name = 'N'.repeat(80);
  const row = toEmSignLogCreate({ accountId: 1, status: 'INITIATED', signer: { name, email } });
  assert.equal(row.SignerEmailID.length, 50);
  assert.equal(row.SignerName, name, 'SignerName holds 500');
  assert.equal(row.CreatedBy.length, 50);
});

test('updates use EmSignLog column names, set SigningVersion 1 only when signed, and have no ModifiedDate', () => {
  assert.deepEqual(
    toEmSignLogUpdate({
      ProviderRefId: '201106',
      DocumentId: '259695',
      SigningUrl: 'https://demo-core.emsigner.com/External/Index?x=1',
      UnsignedPdfPath: 'storage/esign/157118/application-1.pdf',
      ResponseJson: '{}',
    }),
    {
      WorkflowId: '201106',
      DocumentId: '259695',
      SigningURL: 'https://demo-core.emsigner.com/External/Index?x=1',
      OriginalPdfPath: 'storage/esign/157118/application-1.pdf',
      ResponseJson: '{}',
    },
  );

  assert.deepEqual(
    toEmSignLogUpdate({
      Status: 'COMPLETED',
      SignedPdfPath: 'storage/esign/157118/application-1-signed.pdf',
      CompletedDate: new Date('2026-12-09T09:52:07Z'),
      ModifedDate: new Date(),
    }),
    {
      Status: 'Completed',
      SigningVersion: 1,
      SignedPdfPath: 'storage/esign/157118/application-1-signed.pdf',
      CompletedDate: '2026-12-09 15:22:07',
    },
  );

  assert.deepEqual(toEmSignLogUpdate({ Status: 'FAILED', ProviderStatus: 'Recalled' }), { Status: 'Recalled', SigningVersion: null });
});

test('an EmSignLog row reads back in the shape the e-sign service uses, marked as from EmSignLog', () => {
  const record = fromEmSignLogRow({
    EmSignerLogId: 114n,
    AccountCode: 'C-23105',
    AccountID: 157118n,
    WorkflowId: '201106',
    DocumentId: '259695',
    SignerName: 'RUSHIKESH SHINDE',
    SignerEmailID: 'rushikesh.shinde@iprs.org',
    SigningURL: 'https://demo-core.emsigner.com/External/Index?x=1',
    Status: 'Completed',
    OriginalPdfPath: 'a.pdf',
    SignedPdfPath: 'b.pdf',
    CreatedBy: 'RUSHIKESH SHINDE',
    CreatedDate: '2026-12-09 15:05:01',
    CompletedDate: '2026-12-09 15:22:07',
    ResponseJson: '{}',
    SigningVersion: 1,
  });
  assert.deepEqual(record, {
    Store: EMSIGNLOG_STORE,
    ESignId: 114n,
    AccountId: 157118n,
    Provider: 'EMSIGNER',
    ProviderRefId: '201106',
    DocumentId: '259695',
    Status: 'COMPLETED',
    SigningUrl: 'https://demo-core.emsigner.com/External/Index?x=1',
    UnsignedPdfPath: 'a.pdf',
    SignedPdfPath: 'b.pdf',
    ResponseJson: '{}',
    CreateDate: new Date('2026-12-09T09:35:01Z'),
    CompletedDate: new Date('2026-12-09T09:52:07Z'),
  });

  // IPRS leaves SignedPdfPath empty (not NULL) on an unsigned row.
  assert.equal(fromEmSignLogRow({ EmSignerLogId: 1n, AccountID: 1n, Status: 'Pending', SignedPdfPath: '' }).SignedPdfPath, null);
  assert.equal(fromEmSignLogRow(null), null);
});
