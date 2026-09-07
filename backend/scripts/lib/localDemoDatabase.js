export function assertLocalDemoDatabase(env = process.env) {
  const url = new URL(env.DATABASE_URL ?? "");
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !/(local|dev|review|test)/i.test(decodeURIComponent(url.pathname))
    || ['production', 'staging'].includes(env.NODE_ENV)
    || ['production', 'staging'].includes(env.SHOWROOM_ENVIRONMENT)) {
    throw new Error('Demo writes require a verified local development database');
  }
}

export async function verifyLocalDemoDatabase(prisma, env = process.env) {
  assertLocalDemoDatabase(env);
  const [identity] = await prisma.$queryRaw`SELECT current_database() AS database, inet_server_addr()::text AS address`;
  if (!['127.0.0.1', '::1', '::1/128'].includes(identity.address)
    || !/(local|dev|review|test)/i.test(identity.database)) throw new Error('Database server identity is not local development');
}
