// ==================================================================
// A stand-in for DigiLocker, for local work before the partner-portal credentials exist.
//
// authorizeUrl() points at this API's own GET /digilocker/stub/consent page (Allow / Deny), which
// sends the browser to the real callback exactly as DigiLocker would. The rest returns a sample
// PAN and driving licence in DigiLocker's certificate XML, so the real parser and the whole chat
// path run end to end. Never selected unless DIGILOCKER_PROVIDER=stub.
// ==================================================================
import { env } from '../../../../config/env.js';

export const STUB_PAN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Certificate language="99" name="PAN Verification Record" type="PANCR" number="ABCDE1234F" issueDate="01-01-2015" status="A">
  <IssuedBy><Organization name="Income Tax Department" type="CG"/></IssuedBy>
  <IssuedTo><Person name="UDAY RAJKUMAR SINGH" dob="22-02-1999" gender="M"/></IssuedTo>
</Certificate>`;

export const STUB_DL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Certificate language="99" name="Driving Licence" type="DRVLC" number="MH01 20190012345" issueDate="10-03-2019" expiryDate="21-02-2039" status="A">
  <IssuedBy><Organization name="Transport Department, Maharashtra" type="SG"/></IssuedBy>
  <IssuedTo>
    <Person name="UDAY RAJKUMAR SINGH" dob="22-02-1999" gender="M">
      <Address line1="Flat 12, Shanti Niwas" line2="MG Road" locality="Andheri East" district="Mumbai" state="Maharashtra" pin="400069" country="IN"/>
    </Person>
  </IssuedTo>
</Certificate>`;

const ISSUED = [
  { name: 'PAN Verification Record', type: 'file', mime: ['application/pdf', 'application/xml'], uri: 'in.gov.pan-PANCR-ABCDE1234F', doctype: 'PANCR', issuer: 'Income Tax Department', issuerid: 'in.gov.pan' },
  { name: 'Driving License', type: 'file', mime: ['application/pdf', 'application/xml'], uri: 'in.gov.transport-DRVLC-MH0120190012345', doctype: 'DRVLC', issuer: 'Ministry of Road Transport and Highways', issuerid: 'in.gov.transport' },
];

const XML_BY_URI = { [ISSUED[0].uri]: STUB_PAN_XML, [ISSUED[1].uri]: STUB_DL_XML };

// The smallest valid PDF, so DIGILOCKER_STORE_FILES=true has something to store.
const STUB_PDF = Buffer.from('%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

export function createStubDigilockerProvider() {
  function authorizeUrl({ state }) {
    const url = new URL('/digilocker/stub/consent', new URL(env.DIGILOCKER_REDIRECT_URI).origin);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async function exchangeCode({ code }) {
    return {
      access_token: `stub-${code}`,
      expires_in: 3600,
      token_type: 'Bearer',
      scope: 'files.issueddocs partners.PANCR partners.DRVLC',
      digilockerid: '00000000-0000-0000-0000-000000000001',
      name: 'UDAY RAJKUMAR SINGH',
      dob: '22021999',
      gender: 'M',
      eaadhaar: 'N',
    };
  }

  async function listIssued() {
    return ISSUED.map((item) => ({ ...item }));
  }

  async function getXml(_token, uri) {
    const xml = XML_BY_URI[uri];
    if (!xml) throw new Error(`No stub document for ${uri}`);
    return xml;
  }

  async function getFile() {
    return { buffer: STUB_PDF, mimeType: 'application/pdf' };
  }

  async function revoke() {}

  return { authorizeUrl, exchangeCode, listIssued, getXml, getFile, revoke };
}
