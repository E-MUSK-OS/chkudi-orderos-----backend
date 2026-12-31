-- CreateTable
CREATE TABLE "SnapdealAttempt" (
    "digest" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SnapdealAttempt_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "SnapdealConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "encrypted" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SnapdealConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SnapdealAttempt_expiresAt_idx" ON "SnapdealAttempt"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "SnapdealConnection_workspaceId_userId_environment_identity_key" ON "SnapdealConnection"("workspaceId", "userId", "environment", "identity");

-- AddForeignKey
ALTER TABLE "SnapdealAttempt" ADD CONSTRAINT "SnapdealAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SnapdealConnection" ADD CONSTRAINT "SnapdealConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
