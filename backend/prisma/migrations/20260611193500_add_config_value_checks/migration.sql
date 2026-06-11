ALTER TABLE "TourStep"
ADD CONSTRAINT "TourStep_duration_positive_check"
CHECK ("duration" > 0);

ALTER TABLE "ProductMaterial"
ADD CONSTRAINT "ProductMaterial_roughness_range_check"
CHECK ("roughness" IS NULL OR ("roughness" >= 0 AND "roughness" <= 1));

ALTER TABLE "ProductMaterial"
ADD CONSTRAINT "ProductMaterial_metalness_range_check"
CHECK ("metalness" IS NULL OR ("metalness" >= 0 AND "metalness" <= 1));
