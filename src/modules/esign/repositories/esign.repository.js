// ==================================================================
// E-sign repository - data access only.
// One row per signing attempt: emSigner in IPRS's EmSignLog (scripts/add-emsignlog-table.sql),
// DocuSign in App_Accounts_ESign (scripts/add-esign-table.sql);
// Doc_LookUp gives IPRS's own long names for the documents listed on the application form.
// ==================================================================
import { prisma } from '../../../shared/prisma.js';
import { logger } from '../../../utils/logger.js';
import {
  EMSIGNER,
  EMSIGNLOG_LIMITS,
  EMSIGNLOG_STORE,
  fromEmSignLogRow,
  toEmSignLogCreate,
  toEmSignLogUpdate,
} from './emSignLog.mapper.js';

// DocumentLookupId -> IPRS's own name for it ("Identity Proof (Pan Card)."). Empty on a dev DB
// that never imported Doc_LookUp - the caller falls back to its own labels.
async function findDocumentLookupNames(lookupIds) {
  const ids = [...new Set(lookupIds.filter((id) => id != null).map((id) => BigInt(id)))];
  if (!ids.length) return new Map();
  const rows = await prisma.docLookUp.findMany({
    where: { DocumentLookupId: { in: ids } },
    select: { DocumentLookupId: true, DocumentName: true },
  });
  return new Map(rows.map((row) => [String(row.DocumentLookupId), row.DocumentName]));
}

// Which table holds an attempt: emSigner's new ones are in IPRS's EmSignLog, DocuSign's (and emSigner's
// from before EmSignLog) in App_Accounts_ESign. Both come back in App_Accounts_ESign's shape; an
// EmSignLog record carries Store: EMSIGNLOG_STORE (see emSignLog.mapper.js).
function inEmSignLog(signing) {
  return signing?.Store === EMSIGNLOG_STORE;
}

async function createSigning({ accountId, provider, status, signer = {}, unsignedPdfPath = null }) {
  if (provider === EMSIGNER) {
    if (String(signer.email ?? '').trim().length > EMSIGNLOG_LIMITS.email) {
      logger.warn({ accountId: String(accountId) }, 'Signer email is longer than EmSignLog.SignerEmailID holds; saved cut short');
    }
    const row = await prisma.emSignLog.create({ data: toEmSignLogCreate({ accountId, status, signer, unsignedPdfPath }) });
    return fromEmSignLogRow(row);
  }
  return prisma.appAccountsESign.create({
    data: { AccountId: BigInt(accountId), Provider: provider, Status: status, UnsignedPdfPath: unsignedPdfPath },
  });
}

/** Updates the attempt in whichever table it came from. `data` uses App_Accounts_ESign's names. */
async function updateSigning(signing, data) {
  if (inEmSignLog(signing)) {
    const row = await prisma.emSignLog.update({
      where: { EmSignerLogId: BigInt(signing.ESignId) },
      data: toEmSignLogUpdate(data),
    });
    return fromEmSignLogRow(row);
  }
  const { ProviderStatus: _providerStatus, ...columns } = data;
  return prisma.appAccountsESign.update({
    where: { ESignId: BigInt(signing.ESignId) },
    data: { ModifedDate: new Date(), ...columns },
  });
}

/** `store` says which table the id belongs to: EMSIGNLOG_STORE, or anything else for App_Accounts_ESign. */
async function findSigningById(eSignId, store = null) {
  if (store === EMSIGNLOG_STORE) {
    return fromEmSignLogRow(await prisma.emSignLog.findUnique({ where: { EmSignerLogId: BigInt(eSignId) } }));
  }
  return prisma.appAccountsESign.findUnique({ where: { ESignId: BigInt(eSignId) } });
}

// The member's most recent attempt with this provider, whatever its status.
async function findLatestSigning(accountId, provider) {
  if (provider === EMSIGNER) {
    return fromEmSignLogRow(
      await prisma.emSignLog.findFirst({ where: { AccountID: BigInt(accountId) }, orderBy: { EmSignerLogId: 'desc' } }),
    );
  }
  return prisma.appAccountsESign.findFirst({
    where: { AccountId: BigInt(accountId), Provider: provider },
    orderBy: { ESignId: 'desc' },
  });
}

// A member may have more than one attempt (an older link can still be signed after a newer one was
// started) - any completed one means the form is signed. Both tables are checked: emSigner signings
// made before EmSignLog was used are still in App_Accounts_ESign.
async function findCompletedSigning(accountId) {
  const emSigned = await prisma.emSignLog.findFirst({
    where: { AccountID: BigInt(accountId), Status: 'Completed' },
    orderBy: { EmSignerLogId: 'desc' },
  });
  if (emSigned) return fromEmSignLogRow(emSigned);
  return prisma.appAccountsESign.findFirst({
    where: { AccountId: BigInt(accountId), Status: 'COMPLETED' },
    orderBy: { ESignId: 'desc' },
  });
}

async function hasCompletedSigning(accountId) {
  return Boolean(await findCompletedSigning(accountId));
}

export { EMSIGNLOG_STORE };

export const esignRepository = {
  findDocumentLookupNames,
  createSigning,
  updateSigning,
  findSigningById,
  findLatestSigning,
  findCompletedSigning,
  hasCompletedSigning,
};
