// ==================================================================
// Reads DigiLocker's issued-document XML into the same shape OCR produces.
//
// Issued documents come as "Digital Locker XML Certificate Format": a <Certificate> whose
// attributes carry the document number, with the holder in <IssuedTo><Person name dob gender>
// and their address in <Person><Address .../>. All the data sits in attributes, so a small
// element/attribute reader is enough - no XML library.
//
// The output matches what registration.service.js's normalizeExtracted() gives for an OCR read
// (name, pan, dob as DD/MM/YYYY, gender, address, pincode), so persistExtracted() and the review
// page take a DigiLocker document without knowing where it came from.
//
// The certificate layout here is DigiLocker's published generic format. Check the field names
// against a real sandbox document before going live - see fixtures in test/digilocker.test.js.
// ==================================================================

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

function attributesOf(source) {
  const attrs = {};
  for (const m of source.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    attrs[m[1]] = decode(m[3] ?? m[4] ?? '');
  }
  return attrs;
}

// Element tree of { name, attrs, children }. Text content and namespaces prefixes are ignored:
// the certificate format keeps everything this app needs in attributes.
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const text = String(xml ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  for (const m of text.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, rawName, rest, selfClosing] = m;
    const name = rawName.includes(':') ? rawName.split(':').pop() : rawName;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node = { name, attrs: attributesOf(rest), children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function find(node, name) {
  if (!node) return null;
  for (const child of node.children) {
    if (child.name.toLowerCase() === name.toLowerCase()) return child;
    const deeper = find(child, name);
    if (deeper) return deeper;
  }
  return null;
}

const clean = (value) => {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s || undefined;
};

// DigiLocker writes dates as DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD; the rest of the app reads DD/MM/YYYY.
export function toDdMmYyyy(value) {
  const s = clean(value);
  if (!s) return undefined;
  let m = /^(\d{2})[-/.](\d{2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  m = /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  return undefined;
}

function genderOf(value) {
  const g = clean(value)?.toUpperCase();
  if (!g) return undefined;
  if (g.startsWith('M')) return 'M';
  if (g.startsWith('F')) return 'F';
  if (g.startsWith('T') || g === 'O') return 'T';
  return undefined;
}

const ADDRESS_PARTS = ['line1', 'line2', 'house', 'street', 'landmark', 'locality', 'vtc', 'subdistrict', 'district', 'state'];

function addressOf(node) {
  if (!node) return {};
  const a = node.attrs;
  const parts = [];
  for (const key of ADDRESS_PARTS) {
    const value = clean(a[key]);
    if (value && !parts.some((p) => p.toLowerCase() === value.toLowerCase())) parts.push(value);
  }
  // Real licences often write the pincode inside an address line as well ("KANDIVALI EAST 400101"),
  // so it is added (or kept as its own part) only when no other part already carries it.
  const PIN = /\b\d{6}\b/g;
  const attrPin = clean(a.pin ?? a.pincode ?? a.pc);
  const pincode = /^\d{6}$/.test(attrPin ?? '') ? attrPin : (parts.join(' ').match(PIN) ?? []).at(-1);
  const shown = pincode
    ? parts.filter((p, i) => p !== pincode || !parts.some((q, j) => j !== i && q !== pincode && q.match(PIN)?.includes(pincode)))
    : parts;
  const hasPin = pincode && shown.some((p) => p.match(PIN)?.includes(pincode));
  const address = shown.length ? [...shown, ...(pincode && !hasPin ? [pincode] : [])].join(', ') : undefined;
  return { address, pincode, state: clean(a.state) };
}

function findAll(node, name, out = []) {
  for (const child of node?.children ?? []) {
    if (child.name.toLowerCase() === name.toLowerCase()) out.push(child);
    findAll(child, name, out);
  }
  return out;
}

// The holder's address. Issuers do not all fill <Person><Address> the same way: some leave its
// attributes empty and put the address on another <Address> under <IssuedTo> (permanent first), or
// only on the Person's own `address` attribute. The first one that gives an address wins.
function holderAddressOf(issuedTo, person) {
  const candidates = [...findAll(person, 'Address'), ...findAll(issuedTo, 'Address')];
  const ordered = [
    ...candidates.filter((n) => clean(n.attrs.type)?.toLowerCase() === 'permanent'),
    ...candidates,
  ];
  for (const node of ordered) {
    const address = addressOf(node);
    if (address.address) return address;
  }
  const inline = clean(person?.attrs.address);
  return inline ? addressOf({ attrs: { line1: inline } }) : {};
}

function holderOf(tree) {
  const certificate = find(tree, 'Certificate');
  const issuedTo = find(tree, 'IssuedTo');
  const person = find(issuedTo, 'Person') ?? find(tree, 'Person');
  return { certificate, person, address: holderAddressOf(issuedTo, person) };
}

/** PAN card (doctype PANCR) -> { documentType: 'PAN', pan, name, dob, gender, isValid }. */
export function readPan(xml) {
  const { certificate, person } = holderOf(parseXml(xml));
  const pan = clean(certificate?.attrs.number)?.toUpperCase();
  return {
    documentType: 'PAN',
    pan,
    name: clean(person?.attrs.name),
    dob: toDdMmYyyy(person?.attrs.dob),
    gender: genderOf(person?.attrs.gender),
    isValid: Boolean(pan),
  };
}

/** Driving licence (doctype DRVLC) -> the OCR DRIVING_LICENCE shape, address included. */
export function readDrivingLicence(xml) {
  const { certificate, person, address } = holderOf(parseXml(xml));
  const number = clean(certificate?.attrs.number);
  return {
    documentType: 'DRIVING_LICENCE',
    drivingLicence: number,
    name: clean(person?.attrs.name),
    dob: toDdMmYyyy(person?.attrs.dob),
    gender: genderOf(person?.attrs.gender),
    validTill: toDdMmYyyy(certificate?.attrs.expiryDate),
    state: address.state,
    address: address.address,
    pincode: address.pincode,
    isValid: Boolean(number),
  };
}

export const READERS = { PANCR: readPan, DRVLC: readDrivingLicence };
