export function thumbnailUploadUnavailableMessage(capabilities) {
  if (capabilities.provider === "r2") {
    return (
      "R2 is configured read-only. Enable R2 write credentials or choose an existing READY image."
    );
  }
  return (
    "Direct browser upload is unavailable for the current storage provider. " +
    "Choose an existing READY image."
  );
}
