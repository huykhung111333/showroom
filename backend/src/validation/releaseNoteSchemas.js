import { z } from "zod";

const MAX_TITLE_LENGTH = 180;
const MAX_DOCUMENT_NODES = 300;
const MAX_DOCUMENT_DEPTH = 12;
const MAX_TEXT_LENGTH = 12_000;
const MAX_LINK_LENGTH = 2_048;
const MAX_IMAGE_ALT_LENGTH = 300;

const title = z.string().trim().min(1).max(MAX_TITLE_LENGTH);

export const releaseNoteCreateSchema = z.object({
  title,
  body: z.unknown(),
}).strict().superRefine((value, ctx) => validateReleaseNoteDocument(value.body, ctx, ["body"]));

export const releaseNoteUpdateSchema = z.object({
  title: title.optional(),
  body: z.unknown().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.body !== undefined) validateReleaseNoteDocument(value.body, ctx, ["body"]);
});

export function releaseNoteImageAssetIds(document) {
  const ids = [];
  visitDocument(document, (node) => {
    if (node.type === "image") ids.push(node.attrs.assetId);
  });
  return [...new Set(ids)];
}

function validateReleaseNoteDocument(document, ctx, basePath) {
  const state = { nodeCount: 0, textLength: 0 };
  validateNode(document, ctx, basePath, state, 0, "doc");
}

function validateNode(node, ctx, path, state, depth, expectedType) {
  if (depth > MAX_DOCUMENT_DEPTH) return issue(ctx, path, "Document nesting is too deep");
  if (!isPlainObject(node)) return issue(ctx, path, "Document nodes must be objects");
  state.nodeCount += 1;
  if (state.nodeCount > MAX_DOCUMENT_NODES) return issue(ctx, path, "Document has too many nodes");
  if (node.type !== expectedType && !(expectedType === "block" && isBlockType(node.type)) && !(expectedType === "inline" && isInlineType(node.type))) {
    return issue(ctx, [...path, "type"], "Unsupported document node");
  }

  switch (node.type) {
    case "doc":
      requireExactKeys(node, ["type", "content"], ctx, path);
      return validateChildren(node.content, ctx, [...path, "content"], state, depth, "block", 1);
    case "paragraph":
      requireExactKeys(node, ["type", "content"], ctx, path);
      return validateChildren(node.content ?? [], ctx, [...path, "content"], state, depth, "inline", 0);
    case "heading":
      requireExactKeys(node, ["type", "attrs", "content"], ctx, path);
      if (!isPlainObject(node.attrs) || ![2, 3, 4].includes(node.attrs.level) || Object.keys(node.attrs).length !== 1) {
        issue(ctx, [...path, "attrs"], "Heading level must be 2, 3, or 4");
      }
      return validateChildren(node.content ?? [], ctx, [...path, "content"], state, depth, "inline", 1);
    case "bulletList":
    case "orderedList":
      requireExactKeys(node, ["type", "content"], ctx, path);
      return validateChildren(node.content, ctx, [...path, "content"], state, depth, "listItem", 1);
    case "taskList":
      requireExactKeys(node, ["type", "content"], ctx, path);
      return validateChildren(node.content, ctx, [...path, "content"], state, depth, "taskItem", 1);
    case "listItem":
    case "taskItem": {
      const allowed = node.type === "taskItem" ? ["type", "attrs", "content"] : ["type", "content"];
      requireExactKeys(node, allowed, ctx, path);
      if (node.type === "taskItem" && (!isPlainObject(node.attrs) || typeof node.attrs.checked !== "boolean" || Object.keys(node.attrs).length !== 1)) {
        issue(ctx, [...path, "attrs"], "Task item checked must be a boolean");
      }
      return validateChildren(node.content, ctx, [...path, "content"], state, depth, "block", 1);
    }
    case "text":
      requireExactKeys(node, node.marks === undefined ? ["type", "text"] : ["type", "text", "marks"], ctx, path);
      if (typeof node.text !== "string" || node.text.length === 0) issue(ctx, [...path, "text"], "Text must be non-empty");
      state.textLength += typeof node.text === "string" ? node.text.length : 0;
      if (state.textLength > MAX_TEXT_LENGTH) issue(ctx, path, "Document text is too long");
      return validateMarks(node.marks, ctx, [...path, "marks"]);
    case "image":
      requireExactKeys(node, ["type", "attrs"], ctx, path);
      if (!isPlainObject(node.attrs) || typeof node.attrs.assetId !== "string" || !node.attrs.assetId.trim() ||
        typeof node.attrs.altText !== "string" || node.attrs.altText.length > MAX_IMAGE_ALT_LENGTH ||
        Object.keys(node.attrs).length !== 2) {
        issue(ctx, [...path, "attrs"], "Image requires an assetId and bounded altText");
      }
      return;
    default:
      return issue(ctx, [...path, "type"], "Unsupported document node");
  }
}

function validateChildren(children, ctx, path, state, depth, expectedType, minimum) {
  if (!Array.isArray(children) || children.length < minimum) return issue(ctx, path, "Document node has insufficient content");
  children.forEach((child, index) => validateNode(child, ctx, [...path, index], state, depth + 1, expectedType));
}

function validateMarks(marks, ctx, path) {
  if (marks === undefined) return;
  if (!Array.isArray(marks) || marks.length > 3) return issue(ctx, path, "Unsupported text marks");
  for (const [index, mark] of marks.entries()) {
    if (!isPlainObject(mark) || !["bold", "italic", "link"].includes(mark.type)) {
      issue(ctx, [...path, index], "Unsupported text mark");
      continue;
    }
    if (mark.type === "link") {
      if (!isPlainObject(mark.attrs) || Object.keys(mark.attrs).length !== 1 || typeof mark.attrs.href !== "string" || !isSafeLink(mark.attrs.href)) {
        issue(ctx, [...path, index, "attrs"], "Links must use an http or https URL");
      }
    } else if (Object.keys(mark).length !== 1) {
      issue(ctx, [...path, index], "Unsupported text mark attributes");
    }
  }
}

function isSafeLink(value) {
  if (value.length > MAX_LINK_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function isBlockType(type) {
  return ["paragraph", "heading", "bulletList", "orderedList", "taskList", "image"].includes(type);
}

function isInlineType(type) {
  return type === "text";
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function requireExactKeys(value, keys, ctx, path) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    issue(ctx, path, "Document node contains unsupported fields");
  }
}

function issue(ctx, path, message) {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
}

function visitDocument(node, visitor) {
  if (!isPlainObject(node)) return;
  visitor(node);
  if (Array.isArray(node.content)) node.content.forEach((child) => visitDocument(child, visitor));
}
