// Shared contract for the operational Admin list endpoints. Every page is
// bounded and returns { data, total, limit, offset }; callers must never infer
// an unpaginated array from an omitted query string.
export function readAdminListEnvelope(body, endpoint = "Admin list") {
  if (!body || !Array.isArray(body.data)) {
    throw new Error(`${endpoint} returned an invalid list envelope`);
  }
  if (!Number.isInteger(body.total) || body.total < 0) {
    throw new Error(`${endpoint} returned an invalid total`);
  }
  if (!Number.isInteger(body.limit) || body.limit <= 0) {
    throw new Error(`${endpoint} returned an invalid limit`);
  }
  if (!Number.isInteger(body.offset) || body.offset < 0) {
    throw new Error(`${endpoint} returned an invalid offset`);
  }
  return body;
}

export async function collectAdminListPages(loadPage, { endpoint = "Admin list", limit = 100 } = {}) {
  const items = [];
  let offset = 0;

  while (true) {
    const page = readAdminListEnvelope(await loadPage({ limit, offset }), endpoint);
    items.push(...page.data);

    const nextOffset = page.offset + page.data.length;
    if (page.data.length === 0 || nextOffset >= page.total) return items;
    if (nextOffset <= offset) throw new Error(`${endpoint} pagination did not advance`);
    offset = nextOffset;
  }
}
