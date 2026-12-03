---
'api-gateway': patch
---

Fix bulk email issuance sending every credential offer to a single recipient. The issuance service now builds the email payload separately for each row instead of reusing one shared object, so each person receives their own offer link.
