import { useEffect, useState } from "react";

const SCREENSHOT_FILENAME = "showroom-product.png";

export function ShareControls({ canvasRef }) {
  const [shareStatus, setShareStatus] = useState("Share URL");

  useEffect(() => {
    if (shareStatus === "Share URL") {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setShareStatus("Share URL");
    }, 1800);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [shareStatus]);

  function captureScreenshot() {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    canvas.toBlob((blob) => {
      if (!blob) {
        return;
      }

      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = downloadUrl;
      link.download = SCREENSHOT_FILENAME;
      link.click();
      URL.revokeObjectURL(downloadUrl);
    }, "image/png");
  }

  async function copyShareUrl() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
      } else {
        copyUrlWithFallback(window.location.href);
      }

      setShareStatus("Copied");
    } catch {
      setShareStatus("Copy failed");
    }
  }

  return (
    <div className="share-controls" aria-label="Export and share">
      <button type="button" onClick={captureScreenshot}>
        Screenshot PNG
      </button>
      <button type="button" onClick={copyShareUrl}>
        {shareStatus}
      </button>
    </div>
  );
}

function copyUrlWithFallback(url) {
  const input = document.createElement("textarea");

  input.value = url;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}
