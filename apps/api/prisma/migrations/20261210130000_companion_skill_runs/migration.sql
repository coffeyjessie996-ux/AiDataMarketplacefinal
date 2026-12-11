CREATE TABLE "CompanionSkillRun" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "profileId" TEXT NOT NULL,
  "skillId" TEXT NOT NULL,
  "inputText" TEXT NOT NULL,
  "outputText" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompanionSkillRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CompanionSkillRun_userId_profileId_createdAt_idx" ON "CompanionSkillRun"("userId", "profileId", "createdAt");
CREATE INDEX "CompanionSkillRun_status_createdAt_idx" ON "CompanionSkillRun"("status", "createdAt");

ALTER TABLE "CompanionSkillRun" ADD CONSTRAINT "CompanionSkillRun_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanionSkillRun" ADD CONSTRAINT "CompanionSkillRun_profileId_fkey"
FOREIGN KEY ("profileId") REFERENCES "CompanionProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The server API owns access; do not expose these records through Supabase's public Data API.
ALTER TABLE public."CompanionSkillRun" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."CompanionSkillRun" FROM PUBLIC, anon, authenticated;
