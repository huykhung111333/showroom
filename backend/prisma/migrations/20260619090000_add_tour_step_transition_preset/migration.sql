-- Add transitionPreset to TourStep
ALTER TABLE "TourStep" ADD COLUMN "transitionPreset" TEXT DEFAULT 'smooth_orbit';
