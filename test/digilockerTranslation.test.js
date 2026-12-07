// ==================================================================
// The DigiLocker chat phrases in the member's language (node:test).
//
// Every sentence the DigiLocker step adds is a whole dictionary entry, and the two buttons have to
// come back to English when tapped (toSourceText), or the engine would not recognise the choice.
// Run: npm test
// ==================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

process.env.TRANSLATION_ENABLED = 'true';
process.env.TRANSLATION_PROVIDER = 'dictionary';
process.env.TRANSLATION_DICTIONARY_PATH = fileURLToPath(new URL('../translations/flow-translations.json', import.meta.url));
process.env.TRANSLATION_SUPPORTED_LANGUAGES = 'en,hi,mr,gu,bn,ur,ta,kn,te,or';

const { lookup } = await import('../src/modules/translation/dictionary.js');
const { toSourceText } = await import('../src/modules/translation/translation.service.js');
const { DIGILOCKER_TEXT, DIGILOCKER_INTRO, DIGILOCKER_USE, DIGILOCKER_UPLOAD } = await import('../src/modules/conversation/services/typebot/digilockerGate.js');

const LANGUAGES = ['hi', 'mr', 'gu', 'bn', 'ur', 'ta', 'kn', 'te', 'or'];

test('every DigiLocker phrase is translated into every language', () => {
  const phrases = [...Object.values(DIGILOCKER_TEXT), ...Object.values(DIGILOCKER_INTRO), DIGILOCKER_USE, DIGILOCKER_UPLOAD];
  for (const phrase of phrases) {
    for (const language of LANGUAGES) {
      const translated = lookup(phrase, language);
      assert.ok(translated && translated !== phrase, `${language}: "${phrase}" is not translated`);
    }
  }
});

test('a tapped DigiLocker button comes back as the English the engine matches', () => {
  for (const label of [DIGILOCKER_USE, DIGILOCKER_UPLOAD]) {
    for (const language of LANGUAGES) {
      assert.equal(toSourceText(lookup(label, language), language), label, `${language}: "${label}"`);
    }
  }
});
