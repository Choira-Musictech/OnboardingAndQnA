// ==================================================================
// DigiLocker in the chat (see modules/digilocker).
//
// Only for Indian individual members (AccountRegType I). When the flow first asks for the PAN card,
// the member chooses between DigiLocker and uploading. After DigiLocker, the documents it gave are
// used at the steps that ask for them:
//   PAN upload                    -> the DigiLocker PAN, saved and answered automatically
//   permanent address proof type  -> "Driving Licence", when DigiLocker gave one with an address
//   permanent address proof file  -> that driving licence
// Everything else (bank passbook, photo, NOC) is still uploaded.
//
// What DigiLocker gave is read from the database, never from the in-memory session: the member
// comes back from DigiLocker on a fresh page load, which discards the session and resumes from the
// journal (registrationEngine.js). Recognised by variableId like the other gates.
// ==================================================================
import { resolveDocumentType } from './documentTypeMap.js';

export const DIGILOCKER_USE = 'Verify with DigiLocker';
export const DIGILOCKER_UPLOAD = 'Upload documents myself';

export const DIGILOCKER_CHOICE_INPUT = Object.freeze({
  id: 'digilocker-choice',
  type: 'choice input',
  items: [
    { id: 'digilocker-use', content: DIGILOCKER_USE },
    { id: 'digilocker-upload', content: DIGILOCKER_UPLOAD },
  ],
});

// address_proof_type_permanent - see addressProofTypeMap.js.
export const PERMANENT_ADDRESS_TYPE_VARIABLE_ID = 'vwtm9i19qrzl3dxjzifdw6xnp';

export const DIGILOCKER_STEP = Object.freeze({
  PAN_UPLOAD: 'PAN_UPLOAD',
  ADDRESS_TYPE: 'ADDRESS_TYPE',
  ADDRESS_UPLOAD: 'ADDRESS_UPLOAD',
});

/** Which DigiLocker-aware step this flow input is, or null. */
export function digilockerStepFor(input) {
  const variableId = input?.options?.variableId;
  if (!variableId) return null;
  if (input.type === 'file input') {
    const docType = resolveDocumentType(variableId);
    if (docType === 'PAN') return DIGILOCKER_STEP.PAN_UPLOAD;
    if (docType === 'PERMANENT_ADDRESS_PROOF') return DIGILOCKER_STEP.ADDRESS_UPLOAD;
    return null;
  }
  if (input.type === 'choice input' && variableId === PERMANENT_ADDRESS_TYPE_VARIABLE_ID) return DIGILOCKER_STEP.ADDRESS_TYPE;
  return null;
}

export const DIGILOCKER_TEXT = Object.freeze({
  offer: 'You can share your PAN card and driving licence straight from DigiLocker, or upload photos of them yourself.',
  connect: 'Tap "Continue with DigiLocker" to sign in and choose the documents to share. You will come back here afterwards.',
  uploadChosen: 'Okay - please upload your PAN card.',
  choose: 'Please choose one of the options.',
  cancelled: 'You did not share your documents from DigiLocker. You can try again, or upload them yourself.',
  failed: 'We could not get your documents from DigiLocker. You can try again, or upload them yourself.',
  noPan: 'Your DigiLocker did not have a PAN card, so please upload it here.',
  saveFailed: 'We could not use the document from DigiLocker. Please upload it instead.',
  drivingLicenceAddress: 'We will use the driving licence from your DigiLocker as your address proof.',
  drivingLicenceReadFailed: 'We could not get your driving licence from DigiLocker, so please choose and upload an address proof.',
  drivingLicenceNoAddress: 'Your driving licence from DigiLocker does not show an address, so please choose and upload an address proof.',
  shared: 'Shared from DigiLocker',
});

// Card heading per document type - whole sentences, so each translates as one phrase.
export const DIGILOCKER_INTRO = Object.freeze({
  PAN: 'We received your PAN card from DigiLocker:',
  DRIVING_LICENCE: 'We received your driving licence from DigiLocker:',
});
