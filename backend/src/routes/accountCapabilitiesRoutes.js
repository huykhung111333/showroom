import express from "express";

import { serializeAccountCapabilities } from "../lib/accountFeatureConfig.js";

export function createAccountCapabilitiesRouter(config) {
  const router = express.Router();
  const payload = serializeAccountCapabilities(config);

  router.get("/", (req, res) => {
    res.set("Cache-Control", "public, max-age=60");
    res.status(200).json(payload);
  });

  return router;
}
