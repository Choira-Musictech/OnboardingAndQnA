// ==================================================================
// DigiLocker provider factory - selects the implementation from DIGILOCKER_PROVIDER.
// ==================================================================
import { env } from '../../../../config/env.js';
import { createHttpDigilockerProvider } from './httpDigilockerProvider.js';
import { createStubDigilockerProvider } from './stubDigilockerProvider.js';

export function createDigilockerProvider() {
  return env.DIGILOCKER_PROVIDER === 'http' ? createHttpDigilockerProvider() : createStubDigilockerProvider();
}
