import { Fragment } from "react";
import { ExternalLink } from "lucide-react";
import { getReleaseNoteChangeType } from "./releaseNoteDocument.js";

export function ReleaseNoteDocument({ document, images = [] }) {
  const imageUrlById = new Map(images.map((image) => [image.id, image.url]));
  if (!document || document.type !== "doc" || !Array.isArray(document.content)) return null;
  return <div className="release-note-document">{document.content.map((node, index) => <ReleaseNode key={index} node={node} imageUrlById={imageUrlById} />)}</div>;
}

function ReleaseNode({ node, imageUrlById }) {
  const children = Array.isArray(node.content)
    ? node.content.map((child, index) => <ReleaseNode key={index} node={child} imageUrlById={imageUrlById} />)
    : null;

  switch (node?.type) {
    case "paragraph": return <p>{children}</p>;
    case "heading": {
      const Heading = `h${[2, 3, 4].includes(node.attrs?.level) ? node.attrs.level : 2}`;
      return <Heading>{children}</Heading>;
    }
    case "bulletList": return <ul>{children}</ul>;
    case "orderedList": return <ol>{children}</ol>;
    case "listItem": return <li>{children}</li>;
    case "taskList": return <ul className="release-note-document__tasks">{children}</ul>;
    case "taskItem": return <li><input type="checkbox" checked={Boolean(node.attrs?.checked)} readOnly tabIndex={-1} /> <span>{children}</span></li>;
    case "text": return <MarkedText node={node} />;
    case "image": {
      const url = imageUrlById.get(node.attrs?.assetId);
      return url ? <img src={url} alt={node.attrs?.altText ?? ""} loading="lazy" /> : null;
    }
    default: return null;
  }
}

function MarkedText({ node }) {
  let value = node.text ?? "";
  const changeType = getReleaseNoteChangeType(node.text);
  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") value = <strong className={changeType ? `release-note-document__change-label release-note-document__change-label--${changeType}` : undefined}>{value}</strong>;
    if (mark.type === "italic") value = <em>{value}</em>;
    if (mark.type === "link" && isSafeHttpUrl(mark.attrs?.href)) value = <a href={mark.attrs.href} target="_blank" rel="noreferrer">{value}<ExternalLink aria-hidden="true" /></a>;
  }
  return <Fragment>{value}</Fragment>;
}

function isSafeHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
