// ==================================================================
// DigiLocker repository - data access only.
// App_Accounts_DigiLocker holds one row per attempt (see scripts/add-digilocker-table.sql).
// ==================================================================
import { prisma } from '../../../shared/prisma.js';

function createAttempt({ accountId, status, state = null, codeVerifier = null }) {
  return prisma.appAccountsDigiLocker.create({
    data: { AccountId: BigInt(accountId), Status: status, State: state, CodeVerifier: codeVerifier },
  });
}

function updateAttempt(rowId, data) {
  return prisma.appAccountsDigiLocker.update({
    where: { DigiLockerRowId: BigInt(rowId) },
    data: { ModifedDate: new Date(), ...data },
  });
}

function findByState(state) {
  return prisma.appAccountsDigiLocker.findFirst({ where: { State: String(state) } });
}

// The member's most recent attempt or choice, whatever its status.
function findLatest(accountId) {
  return prisma.appAccountsDigiLocker.findFirst({
    where: { AccountId: BigInt(accountId) },
    orderBy: { DigiLockerRowId: 'desc' },
  });
}

export const digilockerRepository = { createAttempt, updateAttempt, findByState, findLatest };
