-- ===================================================================
-- EmSignLog - one row per attempt to e-sign a member's application form with eMudhra emSigner
-- (Indian members, AccountRegType I / C). NRI members sign with DocuSign, which stays in
-- App_Accounts_ESign.
--
-- Name, columns and types are exactly those of IPRS's own EmSignLog table, which their MRA app
-- writes to, and the values follow theirs:
--   Status         Pending (sent to sign), Completed, or emSigner's own word once the member can no
--                  longer sign (Recalled / Expired / Rejected / Declined); Failed if starting failed.
--   CreatedDate,   text 'yyyy-MM-dd HH:mm:ss', India time.
--   CompletedDate
--   SigningVersion 1 once Completed, else NULL.
--
-- Where IPRS's EmSignLog already exists, this script changes nothing and the API writes into that
-- table. The row is written BEFORE the member is sent to emSigner, so a return can always be
-- matched to a known account.
--
-- Apply with:
--   npx prisma db execute --file scripts/add-emsignlog-table.sql --schema prisma/schema.prisma
-- (or sqlcmd ... -f 65001 -i scripts/add-emsignlog-table.sql). Idempotent, safe to re-run.
-- ===================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'EmSignLog' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
    CREATE TABLE dbo.EmSignLog (
        EmSignerLogId    BIGINT IDENTITY(1,1) NOT NULL,
        AccountCode      NVARCHAR(50) NOT NULL,
        AccountID        BIGINT NOT NULL,
        WorkflowId       NVARCHAR(500) NULL,
        DocumentId       NVARCHAR(500) NULL,
        SignerName       NVARCHAR(500) NULL,
        SignerEmailID    NVARCHAR(50) NULL,
        SigningURL       NVARCHAR(1000) NULL,
        Status           NVARCHAR(50) NULL,
        OriginalPdfPath  NVARCHAR(500) NULL,
        SignedPdfPath    NVARCHAR(500) NULL,
        CreatedBy        NVARCHAR(50) NULL,
        CreatedDate      NVARCHAR(50) NULL,
        CompletedDate    NVARCHAR(50) NULL,
        ResponseJson     NVARCHAR(MAX) NULL,
        SigningVersion   INT NULL,
        CONSTRAINT PK_EmSignLog PRIMARY KEY CLUSTERED (EmSignerLogId)
    );
    CREATE INDEX IX_EmSignLog_AccountID ON dbo.EmSignLog(AccountID);
    PRINT 'Created EmSignLog';
END
ELSE
    PRINT 'EmSignLog already exists, skipping';
