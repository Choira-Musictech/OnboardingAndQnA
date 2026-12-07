// ==================================================================
// IPRS Platform Backend - Week 1 (Onboarding & Platform Foundation)
// Environment configuration loader (validated with Zod)
// ==================================================================
import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  JWT_ISSUER: z.string().default('iprs'),

  CORS_ORIGIN: z.string().default('*'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  // How long a phone number waits before it can be sent another login OTP; 0 turns the wait off.
  PHONE_OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(60),

  OTP_PROVIDER: z.enum(['mock', 'sms']).default('mock'),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MOCK_VALUE: z.coerce.string().optional(),
  MSG91_AUT_KEY: z.string().optional(),
  MSG91_TEMP_ID: z.string().optional(),
  MSG91_OTP_LENGTH: z.coerce.number().int().positive().default(4),
  MSG91_OTP_EXPIRY: z.coerce.number().int().positive().default(10),

  /* Email OTP configuration */
  EMAIL_OTP_LENGTH: z.coerce.number().int().positive().default(4),
  EMAIL_OTP_EXPIRY_MINUTES: z.coerce.number().int().positive().default(2),
  EMAIL_OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  EMAIL_OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),

  /* SMTP (Nodemailer) */
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  // z.coerce.boolean() would treat the string "false" as truthy - compare explicitly.
  SMTP_SECURE: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  // The envelope sender. Kept separate from SMTP_USER because relays like ZeptoMail
  // authenticate with a fixed literal username ("emailapikey"), which is not an address -
  // falling back to SMTP_USER there would put a non-address in the From header.
  SMTP_FROM: z.string().optional(),

  // Shown at the pre-payment review when the member says something needs correcting. Optional:
  // blank falls back to "our team will get in touch" rather than printing an empty contact line.
  SUPPORT_CONTACT: z.string().optional(),
  // The one IPRS address shown as "IPRS Email ID" on the registration-complete card and the welcome back.
  IPRS_CONTACT_EMAIL: z.string().default('membership@iprs.org'),
  // Receives the "Successful Registration" notice when a member completes. Blank skips that mail
  // (the member still gets theirs).
  IPRS_MEMBERSHIP_EMAIL: z.string().optional(),

  SPOTIFY_CLIENT_ID: z.string().optional(),
  SPOTIFY_CLIENT_SECRET: z.string().optional(),

  // Work links (the songs a member claims). Role-labelled credits come from the in-house
  // credits service (see work/services/musicCredits.service.js); the oEmbed + Gemini pair below
  // is the fallback for when it can't answer.
  MUSIC_CREDITS_API_BASE_URL: z.string().default('https://spotify.choira.in'),
  // Pathfinder + InnerTube + Gemini happen behind this one call, so it is slower than a plain
  // metadata fetch - a YouTube resolve measured ~10-20s.
  MUSIC_CREDITS_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  // Kill-switch: false skips the credits service entirely and uses the oEmbed/Gemini + Spotify
  // Web API path alone. Same shape as OCR_ENABLED - z.coerce.boolean() would treat "false" as true.
  MUSIC_CREDITS_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),

  // YouTube metadata's key-free path is the oEmbed endpoint (title/channel only) - see
  // work/services/youtube.service.js. YOUTUBE_API_KEY is optional: when set, musicCredits.service.js
  // uses the real YouTube Data API as a fallback description/publish-date source for videos
  // InnerTube has nothing structured for (not registered on YouTube Music).
  YOUTUBE_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  YOUTUBE_API_KEY: z.string().optional(),
  // Gemini splits a YouTube title into song/artists/album. Optional: leave GEMINI_API_KEY blank and
  // the flow falls back to the raw video title instead of breaking.
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-flash-lite-latest'),
  GEMINI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),

  /* Translation of the chatbot's own replies (modules/translation).
   * The flow is authored once in English and translated on the way out, so a flow edit never
   * needs a translated copy. Off by default: with TRANSLATION_ENABLED false - or the chosen
   * provider unconfigured - every member simply gets the English text.
   *
   * TRANSLATION_PROVIDER 'google' is Cloud Translation, the product IPRS asked for. Google no
   * longer accepts a plain API key on that API for every project (401 "API keys are not supported
   * by this API"), so it takes GOOGLE_TRANSLATE_TOKEN, an OAuth/service-account access token,
   * falling back to GOOGLE_TRANSLATE_API_KEY where keys are still permitted. 'gemini' reuses the
   * generative endpoint this repo already calls, which does accept a plain API key. */
  TRANSLATION_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  TRANSLATION_PROVIDER: z.enum(['dictionary', 'gemini', 'google']).default('dictionary'),
  // JSON file of { "English phrase": { "hi": "...", "mr": "...", "gu": "...", "bn": "...", "ur": "...", "ta": "...", "kn": "...", "te": "...", "or": "..." } } used by
  // the 'dictionary' provider. Written once for the flow's fixed wording.
  TRANSLATION_DICTIONARY_PATH: z.string().optional(),
  // The language the Typebot flow itself is written in - never translated to.
  TRANSLATION_SOURCE_LANGUAGE: z.string().default('en'),
  // Must match the codes the frontend offers (src/constants/languages.js).
  TRANSLATION_SUPPORTED_LANGUAGES: z.string().default('en,hi,mr,gu,bn,ur,ta,kn,te,or'),
  TRANSLATION_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  TRANSLATION_CACHE_MAX: z.coerce.number().int().positive().default(5000),
  // Defaults to GEMINI_MODEL when blank.
  TRANSLATION_GEMINI_MODEL: z.string().optional(),
  GOOGLE_TRANSLATE_API_KEY: z.string().optional(),
  GOOGLE_TRANSLATE_TOKEN: z.string().optional(),

  // Shared secret for trusted channel services (the WhatsApp service) calling POST /auth/trusted-login,
  // sent as X-Service-Key. Unset = that endpoint is disabled (404).
  SERVICE_API_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().min(16, 'SERVICE_API_KEY must be at least 16 characters').optional(),
  ),

  DEFAULT_REGISTRATION_STATUS: z.string().default('started'),
  REGISTRATION_TOTAL_STEPS: z.coerce.number().int().positive().default(10),

  OCR_PROVIDER: z.enum(['http', 'stub']).default('http'),
  OCR_API_BASE_URL: z.string().default('https://ocr.choira.io'),
  OCR_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  // Blanket kill-switch for OCR across every doc type (independent of OCR_DOC_TYPES in
  // registration.service.js) - flip to false when ocr.choira.io itself is flaky so chat-flow
  // testing can proceed past uploads without getting stuck in the "please re-upload" retry loop.
  // z.coerce.boolean() would treat the string "false" as truthy - compare the string explicitly.
  OCR_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),
  // Blanket kill-switch for the GST verify gate (independent of OCR_ENABLED) - flip to false to
  // test the chat flow past the GST step without needing a real, valid-format GSTIN on hand.
  // Mirrors OCR_ENABLED's exact shape/reasoning.
  GST_VERIFY_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),
  // Blanket kill-switch for the `name` field sent to DRIVING_LICENCE/PASSPORT/VOTER_ID/BANK/GST OCR
  // calls (independent of OCR_ENABLED) - flip to false to stop the OCR service's own name-match check
  // from blocking uploads (e.g. NAME_MISMATCH) without needing a document in the account holder's
  // actual name on hand. This app has no cross-document name check of its own - this is the only
  // name-verification switch left. Mirrors OCR_ENABLED's exact shape/reasoning.
  OCR_NAME_VERIFICATION_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),

  /* The onboarding flow runs inside this backend (conversation/services/flow/flowEngine.js) - no
     Typebot server. Chat uploads are kept here, under UPLOAD_DIR, and served back at
     DOCUMENT_LINK_BASE_URL/uploads/<token>/<file> (conversation/services/flow/uploadStorage.js).
     Keep it outside the deploy folder: a path inside the release directory is wiped on deploy. */
  UPLOAD_DIR: z.string().default('uploads/files'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().positive().default(10),
  // The two folders every member's uploads are also copied to (see documentStorage.service.js):
  // photos as MPU_<AccountId>_<file>, documents as MRU_<AccountId>_<DocumentLookupId>_<file>.
  // Blank turns that copy off.
  MEMBER_PHOTO_DIR: z.string().default('uploads/MemberPhoto'),
  MEMBER_DOCUMENT_DIR: z.string().default('uploads/MemberDocuments'),

  /* Signed document links - a resumed chat reads its documents back through this
     API, because the uploader's bucket sends no CORS headers. */
  DOCUMENT_LINK_BASE_URL: z.string().default('https://api.iprsv2.choira.in'),
  DOCUMENT_LINK_TTL_HOURS: z.coerce.number().int().positive().default(24),
  DOCUMENT_LINK_ALLOWED_HOSTS: z
    .string()
    .default('s3.us-east-1.amazonaws.com,s3.amazonaws.com'),
  // Also write every log line to this file (e.g. logs/backend.log). Blank = terminal only.
  LOG_FILE: z.string().optional().default(''),

  /* PayU Payment Gateway */
  PAYU_KEY: z.string().optional().default('test_key'),
  PAYU_SALT: z.string().optional().default('test_salt'),
  PAYU_BASE_URL: z.string().default('https://test.payu.in'),
  PAYU_WEBSERVICE_URL: z.string().default('https://test.payu.in/merchant/postservice.php?form=2'),
  // No PAYU_DEFAULT_AMOUNT: the fee is never configurable or client-supplied. It is resolved
  // server-side from the member's own registration type (AccountRegType) via payu/feeSchedule.js, and
  // initiatePayment() refuses to start a payment it cannot price rather than falling back.
  // Where PayU itself POSTs the payment result back to (surl/furl sent in the initiate request) -
  // must be OUR OWN publicly reachable /payment/callback endpoint, not a page PayU or the frontend
  // owns. Optional so an unconfigured deploy falls back to PAYU_SUCCESS_URL/FAILURE_URL below
  // (payment.service.js's old behaviour) rather than failing outright.
  PAYU_CALLBACK_URL: z.string().optional(),
  // Where the member's BROWSER ends up after our /payment/callback has processed PayU's postback -
  // a frontend page, not PayU's own. payment.controller.js redirects here with ?txnid&status.
  PAYU_SUCCESS_URL: z.string().optional(),
  // Comma-separated sites a member may be returned to after paying. The origins of
  // PAYU_SUCCESS_URL/PAYU_FAILURE_URL are always allowed; list any other domains here.
  PAYU_RETURN_ORIGINS: z.string().optional().default(''),
  PAYU_FAILURE_URL: z.string().optional(),
  PAYU_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),

  /* E-sign of the application form, after payment: review -> payment -> sign -> complete */
  // Off by default: with it off, payment completes the registration, as before.
  // Same string shape as OCR_ENABLED - z.coerce.boolean() would treat "false" as true.
  ESIGN_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  // eMudhra / emSigner (Aadhaar eSign) for Indian members (AccountRegType I / C).
  EMSIGNER_BASE_URL: z.string().default('https://demoapi-core.emsigner.com'),
  EMSIGNER_APP_NAME: z.string().optional(),
  EMSIGNER_SECRET_KEY: z.string().optional(),
  EMSIGNER_ENVIRONMENT: z.string().default('Development'),
  // The IPRS account that starts each signing request (emSigner's "EmailId").
  EMSIGNER_INITIATOR_EMAIL: z.string().optional(),
  // Public URL of GET /esign/emsigner/return - emSigner sends the member's browser there.
  EMSIGNER_RETURN_URL: z.string().optional(),
  EMSIGNER_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
  // DocuSign embedded signing for NRI members (AccountRegType NI / NC), JWT grant as IPRS's user.
  DOCUSIGN_INTEGRATION_KEY: z.string().optional(),
  DOCUSIGN_USER_ID: z.string().optional(),
  DOCUSIGN_ACCOUNT_ID: z.string().optional(),
  DOCUSIGN_AUTH_SERVER: z.string().default('account-d.docusign.com'),
  DOCUSIGN_BASE_PATH: z.string().default('https://demo.docusign.net/restapi'),
  // RSA private key of the integration (PEM file, kept out of git - see keys/ in .gitignore).
  DOCUSIGN_PRIVATE_KEY_PATH: z.string().optional(),
  // Public URL of GET /esign/docusign/return - DocuSign sends the member's browser there.
  DOCUSIGN_RETURN_URL: z.string().optional(),
  DOCUSIGN_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  // Frontend page the member lands on after signing (?status=...).
  ESIGN_RESULT_URL: z.string().default('http://localhost:5173/esign/result'),
  // Where unsigned and signed PDFs are kept (relative to the backend folder).
  ESIGN_STORAGE_DIR: z.string().default('uploads/esign'),

  /* DigiLocker (Requester API v1.12): an Indian individual member shares their PAN and driving
     licence from DigiLocker instead of uploading photos for OCR. See modules/digilocker. */
  // Off by default: with it off, the chat never offers DigiLocker and nothing else changes.
  DIGILOCKER_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  // http = the real DigiLocker; stub = a built-in consent page and sample documents, for local work
  // before the partner-portal credentials exist.
  DIGILOCKER_PROVIDER: z.enum(['http', 'stub']).default('stub'),
  DIGILOCKER_BASE_URL: z.string().default('https://api.digitallocker.gov.in/public/oauth2'),
  DIGILOCKER_CLIENT_ID: z.string().optional(),
  DIGILOCKER_CLIENT_SECRET: z.string().optional(),
  // Public URL of GET /digilocker/callback. Must match the redirect URI registered on the partner
  // portal exactly.
  DIGILOCKER_REDIRECT_URI: z.string().default('http://localhost:4000/digilocker/callback'),
  // Frontend page the member lands on after DigiLocker (?status=success|cancelled|failed).
  DIGILOCKER_RESULT_URL: z.string().default('http://localhost:5173/digilocker/result'),
  // Shown on DigiLocker's consent screen - only document types approved for this client id.
  DIGILOCKER_REQ_DOCTYPES: z.string().default('PANCR,DRVLC'),
  DIGILOCKER_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  // DigiLocker's terms forbid keeping documents after the transaction unless a law requires it.
  // false = keep only the details read from them; true = also keep the PDF, like an upload (only once
  // IPRS confirms it must keep KYC copies).
  DIGILOCKER_STORE_FILES: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('âŒ Invalid environment configuration:');
  // eslint-disable-next-line no-console
  console.error(JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
  process.exit(1);
}

export const env = Object.freeze({
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
});
