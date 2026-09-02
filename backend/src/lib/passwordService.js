import bcrypt from "bcryptjs";

import { ApiError } from "../middleware/errors.js";

export async function changeOwnPassword(
  { userId, currentSessionId, currentPassword, newPassword },
  client,
) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { id: true, passwordHash: true, status: true },
  });
  if (!user || !user.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new ApiError(401, "Current password is incorrect");
  }

  const passwordHash = bcrypt.hashSync(newPassword, 10);
  await client.$transaction([
    client.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        status: user.status === "PENDING_PASSWORD_CHANGE" ? "ACTIVE" : user.status,
      },
    }),
    client.session.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        id: { not: currentSessionId },
      },
      data: { revokedAt: new Date() },
    }),
  ]);
  return user.id;
}
