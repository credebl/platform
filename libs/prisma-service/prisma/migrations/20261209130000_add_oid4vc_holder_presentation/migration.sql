-- CreateTable
CREATE TABLE "oid4vc_holder_presentation" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "verifierClientId" TEXT,
    "status" VARCHAR(20) NOT NULL,
    "verifierStatus" INTEGER,
    "credentialQueryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createDateTime" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oid4vc_holder_presentation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oid4vc_holder_presentation_userId_createDateTime_idx" ON "oid4vc_holder_presentation"("userId", "createDateTime");

-- AddForeignKey
ALTER TABLE "oid4vc_holder_presentation" ADD CONSTRAINT "oid4vc_holder_presentation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
