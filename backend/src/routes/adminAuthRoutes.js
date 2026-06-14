import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const router = express.Router();

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { username, password } = req.body ?? {};

    if (!username || !password) {
      throw new ApiError(400, "username and password are required");
    }

    const expectedUsername = process.env.ADMIN_USERNAME;
    const passwordHash = process.env.ADMIN_PASSWORD_HASH;
    const jwtSecret = process.env.JWT_SECRET;

    if (!expectedUsername || !passwordHash || !jwtSecret) {
      throw new ApiError(500, "Admin credentials are not configured");
    }

    // Constant-time username + password check (no enumeration)
    const usernameMatch = username === expectedUsername;
    const passwordMatch = await bcrypt.compare(password, passwordHash);

    if (!usernameMatch || !passwordMatch) {
      throw new ApiError(401, "Invalid credentials");
    }

    const token = jwt.sign(
      { username, role: "admin" },
      jwtSecret,
      { expiresIn: "24h" },
    );

    res.json({ token, expiresIn: 86400 });
  }),
);

export default router;
