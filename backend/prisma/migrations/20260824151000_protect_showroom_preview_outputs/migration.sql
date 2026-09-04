-- A completed generated capture is an active content reference. Do not let a
-- later Asset delete null the job's output pointer and silently break cards.
ALTER TABLE "ShowroomPreviewJob"
  DROP CONSTRAINT "ShowroomPreviewJob_outputImageAssetId_fkey";

ALTER TABLE "ShowroomPreviewJob"
  ADD CONSTRAINT "ShowroomPreviewJob_outputImageAssetId_fkey"
  FOREIGN KEY ("outputImageAssetId") REFERENCES "Asset"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
