export const EMPTY_RELEASE_NOTE_DOCUMENT = Object.freeze({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
});

const CHANGE_TYPE_BY_LABEL = new Map([
  ["moi", "new"],
  ["cai thien", "improved"],
  ["cap nhat", "updated"],
  ["thay doi", "changed"],
  ["da xoa", "removed"],
  ["chuyen dich", "moved"],
  ["new", "new"],
  ["improved", "improved"],
  ["updated", "updated"],
  ["changed", "changed"],
  ["removed", "removed"],
  ["moved", "moved"],
]);

export function getReleaseNoteChangeType(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase();
  return CHANGE_TYPE_BY_LABEL.get(normalized) ?? null;
}

export function toEditorDocument(document, assetsById) {
  return transformNodes(document, (node) => {
    if (node.type !== "image") return node;
    const assetId = node.attrs?.assetId ?? "";
    const asset = assetsById.get(assetId);
    return {
      ...node,
      attrs: { src: asset?.publicUrl ?? "", alt: node.attrs?.altText ?? "", title: assetId },
    };
  });
}

export function toStoredReleaseNoteDocument(document) {
  return normalizeStoredNode(document);
}

function transformNodes(node, transform) {
  if (!node || typeof node !== "object" || Array.isArray(node)) return node;
  const next = {
    ...node,
    ...(Array.isArray(node.content) ? { content: node.content.map((child) => transformNodes(child, transform)) } : {}),
  };
  return transform(next);
}

// Tiptap carries presentation defaults such as link target/rel and ordered-list
// start/type attributes. Persist only our deliberately small API document shape.
function normalizeStoredNode(node) {
  const content = Array.isArray(node?.content)
    ? node.content.map(normalizeStoredNode).filter(Boolean)
    : undefined;
  switch (node?.type) {
    case "doc":
    case "paragraph":
    case "bulletList":
    case "orderedList":
    case "taskList":
    case "listItem":
      return { type: node.type, content: content ?? [] };
    case "heading":
      return { type: "heading", attrs: { level: node.attrs?.level }, content: content ?? [] };
    case "taskItem":
      return { type: "taskItem", attrs: { checked: Boolean(node.attrs?.checked) }, content: content ?? [] };
    case "image":
      return {
        type: "image",
        attrs: {
          assetId: typeof node.attrs?.title === "string" ? node.attrs.title : "",
          altText: typeof node.attrs?.alt === "string" ? node.attrs.alt : "",
        },
      };
    case "text":
      if (typeof node.text !== "string" || node.text.length === 0) return null;
      return {
        type: "text",
        text: node.text,
        ...(Array.isArray(node.marks) && node.marks.length > 0
          ? { marks: node.marks.flatMap(normalizeStoredMark) }
          : {}),
      };
    default:
      return { type: "paragraph", content: [] };
  }
}

function normalizeStoredMark(mark) {
  if (mark?.type === "bold" || mark?.type === "italic") return [{ type: mark.type }];
  if (mark?.type === "link" && typeof mark.attrs?.href === "string") {
    return [{ type: "link", attrs: { href: mark.attrs.href } }];
  }
  return [];
}
