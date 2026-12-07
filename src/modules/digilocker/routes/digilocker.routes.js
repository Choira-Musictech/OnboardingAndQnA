// ==================================================================
// DigiLocker routes.
// ==================================================================
import { Router } from 'express';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/auth.js';
import * as digilockerController from '../controllers/digilocker.controller.js';

const router = Router();

// DigiLocker's redirect after consent (public - the browser arrives without our token).
router.get('/callback', digilockerController.callback);

router.post('/start', authenticate, digilockerController.start);
router.get('/status', authenticate, digilockerController.status);

// Local stand-in for DigiLocker's consent screen. Never mounted with the real provider.
if (env.DIGILOCKER_PROVIDER === 'stub') {
  router.get('/stub/consent', digilockerController.stubConsent);
}

export default router;
