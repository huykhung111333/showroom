export class StorageError extends Error {
  constructor(code, message, options = {}) {
    super(message, options);
    this.code = code;
  }
}

export class InvalidStorageKeyError extends StorageError {
  constructor(message) {
    super("INVALID_STORAGE_KEY", message);
  }
}

export class MissingStorageObjectError extends StorageError {
  constructor(key) {
    super("STORAGE_OBJECT_MISSING", `Storage object "${key}" does not exist`);
  }
}

export class StorageOperationError extends StorageError {
  constructor(operation) {
    super("STORAGE_OPERATION_FAILED", `Storage ${operation} failed`);
  }
}
