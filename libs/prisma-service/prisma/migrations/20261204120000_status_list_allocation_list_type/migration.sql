-- Each status list holds one kind of entry: SD-JWT VCs need an IETF Token Status List and W3C VCs a
-- BitstringStatusListCredential, so allocations are kept apart by kind. Existing lists keep a null kind
-- and are closed, since new allocations never reuse them. "isActive" only marks the list that takes new
-- allocations: credentials already issued on these lists can still be revoked by list id.
ALTER TABLE "status_list_allocation" ADD COLUMN "listType" TEXT;

UPDATE "status_list_allocation" SET "isActive" = false WHERE "listType" IS NULL AND "isActive" = true;

-- CreateIndex
CREATE INDEX "status_list_allocation_orgId_issuerDid_listType_isActive_idx" ON "status_list_allocation"("orgId", "issuerDid", "listType", "isActive");
