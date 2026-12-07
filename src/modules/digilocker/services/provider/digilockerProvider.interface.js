// ==================================================================
// DigiLocker provider contract. Implementations: httpDigilockerProvider.js (the real
// DigiLocker Requester API) and stubDigilockerProvider.js (local work, no credentials).
// Selected by DIGILOCKER_PROVIDER in digilockerProvider.factory.js.
// ==================================================================

/**
 * @typedef {object} DigilockerToken
 * @property {string} access_token
 * @property {string} [scope]
 * @property {string} [digilockerid]
 * @property {string} [name]
 * @property {string} [dob]       DDMMYYYY
 * @property {string} [gender]    M | F | T
 */

/**
 * @typedef {object} IssuedDocument
 * @property {string} uri
 * @property {string} doctype     e.g. PANCR, DRVLC
 * @property {string} [name]
 * @property {string} [issuer]
 * @property {string|string[]} [mime]
 */

/**
 * @typedef {object} DigilockerProvider
 * @property {(args: { state: string, codeChallenge: string }) => string} authorizeUrl
 * @property {(args: { code: string, codeVerifier: string }) => Promise<DigilockerToken>} exchangeCode
 * @property {(accessToken: string) => Promise<IssuedDocument[]>} listIssued
 * @property {(accessToken: string, uri: string) => Promise<string>} getXml
 * @property {(accessToken: string, uri: string) => Promise<{ buffer: Buffer, mimeType: string }>} getFile
 * @property {(accessToken: string) => Promise<void>} revoke
 */

export {};
