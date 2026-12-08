-- Each status list holds one kind of entry: SD-JWT VCs need an IETF Token Status List and W3C VCs a
-- BitstringStatusListCredential, so allocations are kept apart by kind. Existing lists keep a null kind:
-- their credentials can still be revoked by list id, but new allocations never reuse them.
ALTER TABLE "status_list_allocation" ADD COLUMN "listType" TEXT;

-- CreateIndex
CREATE INDEX "status_list_allocation_orgId_issuerDid_listType_isActive_idx" ON "status_list_allocation"("orgId", "issuerDid", "listType", "isActive");
