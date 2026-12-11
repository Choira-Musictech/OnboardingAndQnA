// ==================================================================
// EmSignLog <-> the signing record esign.service works with.
//
// emSigner attempts live in IPRS's own EmSignLog table, with IPRS's column names and values:
// Status Pending / Completed / emSigner's word for a dead workflow, dates as India-time text
// ('2026-12-09 15:05:01'), SigningVersion 1 once signed. The service keeps one shape for both
// providers - the App_Accounts_ESign column names and INITIATED / COMPLETED / FAILED - and this
// file translates between the two. Pure functions, no database access.
// ==================================================================

export const EMSIGNER = 'EMSIGNER';

// Marks a record that came from EmSignLog, so updates go back to the same table.
export const EMSIGNLOG_STORE = 'EmSignLog';

// Column sizes of EmSignLog (scripts/add-emsignlog-table.sql).
export const EMSIGNLOG_LIMITS = Object.freeze({
  accountCode: 50,
  name: 500,
  email: 50,
  createdBy: 50,
  status: 50,
  workflowId: 500,
  documentId: 500,
  url: 1000,
  path: 500,
});

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const IST_TEXT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;

function fit(value, max) {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, max) : null;
}

/** A Date as India-time text, 'yyyy-MM-dd HH:mm:ss', whatever the server's own time zone. */
export function formatIstDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 19).replace('T', ' ');
}

/** India-time text back to a Date; null for anything else (including IPRS's 'NULL' text). */
export function parseIstDateTime(text) {
  const match = IST_TEXT.exec(String(text ?? '').trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s) - IST_OFFSET_MS);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** AccountCode as IPRS writes it ('C-23097'); App_Accounts may hold it lower case, or not at all. */
export function accountCodeFor(accountCode, accountId) {
  const code = String(accountCode ?? '').trim().toUpperCase();
  return (code || `C-${accountId}`).slice(0, EMSIGNLOG_LIMITS.accountCode);
}

/** Our status -> EmSignLog's. A dead workflow keeps emSigner's own word ('Recalled'). */
export function toEmSignLogStatus(status, providerStatus = null) {
  if (status === 'INITIATED') return 'Pending';
  if (status === 'COMPLETED') return 'Completed';
  const word = String(providerStatus ?? '').trim();
  return word ? (word[0].toUpperCase() + word.slice(1).toLowerCase()).slice(0, EMSIGNLOG_LIMITS.status) : 'Failed';
}

/** EmSignLog's status -> ours. Anything but Pending / Completed (Recalled, Superseded...) is over. */
export function fromEmSignLogStatus(text) {
  const status = String(text ?? '').trim().toLowerCase();
  if (status === 'pending') return 'INITIATED';
  if (status === 'completed') return 'COMPLETED';
  return 'FAILED';
}

/** The EmSignLog row for a new attempt. `signer` comes from App_Accounts. */
export function toEmSignLogCreate({ accountId, status, signer = {}, unsignedPdfPath = null, now = new Date() }) {
  const name = fit(signer.name, EMSIGNLOG_LIMITS.name);
  return {
    AccountCode: accountCodeFor(signer.accountCode, accountId),
    AccountID: BigInt(accountId),
    SignerName: name,
    SignerEmailID: fit(signer.email, EMSIGNLOG_LIMITS.email),
    Status: toEmSignLogStatus(status),
    OriginalPdfPath: fit(unsignedPdfPath, EMSIGNLOG_LIMITS.path),
    CreatedBy: fit(name, EMSIGNLOG_LIMITS.createdBy),
    CreatedDate: formatIstDateTime(now),
  };
}

/**
 * An update in our names -> EmSignLog columns. Only the fields present are written; ModifedDate has
 * no column in EmSignLog and is dropped. `ProviderStatus` is emSigner's word for a dead workflow.
 */
export function toEmSignLogUpdate(data) {
  const out = {};
  if ('ProviderRefId' in data) out.WorkflowId = fit(data.ProviderRefId, EMSIGNLOG_LIMITS.workflowId);
  if ('DocumentId' in data) out.DocumentId = fit(data.DocumentId, EMSIGNLOG_LIMITS.documentId);
  if ('SigningUrl' in data) out.SigningURL = fit(data.SigningUrl, EMSIGNLOG_LIMITS.url);
  if ('UnsignedPdfPath' in data) out.OriginalPdfPath = fit(data.UnsignedPdfPath, EMSIGNLOG_LIMITS.path);
  if ('SignedPdfPath' in data) out.SignedPdfPath = fit(data.SignedPdfPath, EMSIGNLOG_LIMITS.path);
  if ('ResponseJson' in data) out.ResponseJson = data.ResponseJson ?? null;
  if ('CompletedDate' in data) out.CompletedDate = formatIstDateTime(data.CompletedDate);
  if ('Status' in data) {
    out.Status = toEmSignLogStatus(data.Status, data.ProviderStatus);
    out.SigningVersion = data.Status === 'COMPLETED' ? 1 : null;
  }
  return out;
}

/** An EmSignLog row -> the record shape esign.service reads (App_Accounts_ESign's names). */
export function fromEmSignLogRow(row) {
  if (!row) return null;
  return {
    Store: EMSIGNLOG_STORE,
    ESignId: row.EmSignerLogId,
    AccountId: row.AccountID,
    Provider: EMSIGNER,
    ProviderRefId: row.WorkflowId ?? null,
    DocumentId: row.DocumentId ?? null,
    Status: fromEmSignLogStatus(row.Status),
    SigningUrl: row.SigningURL ?? null,
    UnsignedPdfPath: row.OriginalPdfPath ?? null,
    SignedPdfPath: row.SignedPdfPath || null,
    ResponseJson: row.ResponseJson ?? null,
    CreateDate: parseIstDateTime(row.CreatedDate),
    CompletedDate: parseIstDateTime(row.CompletedDate),
  };
}
