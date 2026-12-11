CREATE TABLE "CompanionConversation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "profileId" TEXT NOT NULL,
  "messages" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompanionConversation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CompanionConversation_userId_profileId_key" ON "CompanionConversation"("userId", "profileId");
CREATE INDEX "CompanionConversation_profileId_updatedAt_idx" ON "CompanionConversation"("profileId", "updatedAt");

ALTER TABLE "CompanionConversation" ADD CONSTRAINT "CompanionConversation_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanionConversation" ADD CONSTRAINT "CompanionConversation_profileId_fkey"
FOREIGN KEY ("profileId") REFERENCES "CompanionProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Conversation records are accessed only through the authenticated server API.
ALTER TABLE public."CompanionConversation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."CompanionConversation" FROM PUBLIC, anon, authenticated;
