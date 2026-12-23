ALTER TYPE "BulkWhatsappSalutation" ADD VALUE IF NOT EXISTS 'MERHABA';

INSERT INTO "CustomerTagOnCustomer" ("customerId", "tagId", "assignedAt")
SELECT link."customerId", canonical.id, link."assignedAt"
FROM "CustomerTagOnCustomer" link
JOIN "CustomerTag" broken ON broken.id = link."tagId" AND broken.name = 'KARA L?STE'
JOIN "CustomerTag" canonical ON canonical.name = 'KARA LİSTE'
ON CONFLICT ("customerId", "tagId") DO NOTHING;

DELETE FROM "CustomerTagOnCustomer"
WHERE "tagId" IN (SELECT id FROM "CustomerTag" WHERE name = 'KARA L?STE');

DELETE FROM "CustomerTag" WHERE name = 'KARA L?STE';

UPDATE "Customer" AS customer
SET "blacklisted" = true
WHERE EXISTS (
  SELECT 1
  FROM "CustomerTagOnCustomer" link
  JOIN "CustomerTag" tag ON tag.id = link."tagId"
  WHERE link."customerId" = customer.id
    AND tag.name = 'KARA LİSTE'
);

INSERT INTO "CustomerTagOnCustomer" ("customerId", "tagId", "assignedAt")
SELECT customer.id, tag.id, NOW()
FROM "Customer" customer
JOIN "CustomerTag" tag ON tag.name = 'KARA LİSTE'
WHERE customer."blacklisted" = true
ON CONFLICT ("customerId", "tagId") DO NOTHING;
