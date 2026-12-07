-- ===================================================================
-- App_Accounts_DigiLocker - one row per DigiLocker attempt (or "I'll upload myself" choice).
--
-- An Indian individual member can share their PAN and driving licence from DigiLocker instead of
-- uploading photos. The row is written BEFORE the member is sent to DigiLocker: State is the OAuth
-- `state` the callback must bring back, and CodeVerifier the PKCE secret for the token exchange
-- (cleared once used). A callback whose state is not in this table is ignored.
--
-- Status: INITIATED (sent to DigiLocker), COMPLETED (documents read), CANCELLED (member declined
-- consent), FAILED, DECLINED (member chose to upload instead - no State).
-- ResultJson holds the details read from the documents. DigiLocker's access token is never stored.
--
-- Apply with:
--   npx prisma db execute --file scripts/add-digilocker-table.sql --schema prisma/schema.prisma
-- Idempotent, safe to re-run. The AppAccountsDigiLocker model in prisma/schema.prisma mirrors it;
-- run `npx prisma generate` after.
-- ===================================================================

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'App_Accounts_DigiLocker')
BEGIN
    CREATE TABLE dbo.App_Accounts_DigiLocker (
        DigiLockerRowId  BIGINT IDENTITY(1,1) NOT NULL,
        AccountId        BIGINT NOT NULL,
        State            NVARCHAR(100) NULL,
        CodeVerifier     NVARCHAR(200) NULL,
        Status           NVARCHAR(20) NOT NULL,
        DigiLockerId     NVARCHAR(50) NULL,
        Scope            NVARCHAR(1000) NULL,
        ResultJson       NVARCHAR(MAX) NULL,
        CreateDate       DATETIME NOT NULL CONSTRAINT DF_App_Accounts_DigiLocker_CreateDate DEFAULT (GETDATE()),
        ModifedDate      DATETIME NULL,
        CompletedDate    DATETIME NULL,
        CONSTRAINT PK_App_Accounts_DigiLocker PRIMARY KEY CLUSTERED (DigiLockerRowId)
    );
    CREATE INDEX IX_App_Accounts_DigiLocker_AccountId ON dbo.App_Accounts_DigiLocker(AccountId);
    CREATE UNIQUE INDEX UQ_App_Accounts_DigiLocker_State ON dbo.App_Accounts_DigiLocker(State) WHERE State IS NOT NULL;
    PRINT 'Created App_Accounts_DigiLocker';
END
ELSE
    PRINT 'App_Accounts_DigiLocker already exists, skipping';
