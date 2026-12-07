// ==================================================================
// DigiLocker controller - thin request dispatching and response formatting.
// ==================================================================
import { env } from '../../../config/env.js';
import { ok } from '../../../shared/response.js';
import { digilockerService } from '../services/digilocker.service.js';

export const start = async (req, res, next) => {
  try {
    return ok(res, { data: await digilockerService.start(req.user.id) });
  } catch (err) {
    return next(err);
  }
};

export const status = async (req, res, next) => {
  try {
    return ok(res, { data: await digilockerService.getStatus(req.user.id) });
  } catch (err) {
    return next(err);
  }
};

// DigiLocker sends the member's browser here (?code&state, or ?error&state when they decline).
// Always forwarded to the frontend's result page, which resumes the chat.
export const callback = async (req, res, next) => {
  try {
    const result = await digilockerService.handleCallback({
      state: req.query.state,
      code: req.query.code,
      error: req.query.error,
    });
    const target = new URL(env.DIGILOCKER_RESULT_URL);
    target.searchParams.set('status', result);
    return res.redirect(302, target.toString());
  } catch (err) {
    return next(err);
  }
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// DIGILOCKER_PROVIDER=stub only: stands in for DigiLocker's consent screen.
export const stubConsent = (req, res) => {
  const state = encodeURIComponent(String(req.query.state ?? ''));
  const callbackUrl = env.DIGILOCKER_REDIRECT_URI;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DigiLocker (test)</title></head><body style="font-family:system-ui;max-width:420px;margin:48px auto;padding:0 16px">
<h2>DigiLocker - test consent</h2>
<p>This is a stand-in for DigiLocker, used until the real credentials are set up. It shares a sample PAN card and driving licence.</p>
<p><a href="${escapeHtml(`${callbackUrl}?code=stub-code&state=${state}`)}">Allow</a> &nbsp; | &nbsp;
<a href="${escapeHtml(`${callbackUrl}?error=access_denied&error_description=User+denied&state=${state}`)}">Deny</a></p>
</body></html>`);
};
