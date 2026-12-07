-- CreateTable
CREATE TABLE IF NOT EXISTS "UserActivityLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "userEmail" TEXT,
    "userRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "entityId" TEXT,
    "entityNo" TEXT,
    "method" TEXT,
    "path" TEXT,
    "description" TEXT NOT NULL,
    "details" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserActivityLog_workspaceId_createdAt_idx" ON "UserActivityLog"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserActivityLog_workspaceId_userId_createdAt_idx" ON "UserActivityLog"("workspaceId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserActivityLog_workspaceId_action_createdAt_idx" ON "UserActivityLog"("workspaceId", "action", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserActivityLog_workspaceId_module_createdAt_idx" ON "UserActivityLog"("workspaceId", "module", "createdAt");
