ALTER TABLE "BulkWhatsappCampaign"
ADD COLUMN "tagExcludeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
