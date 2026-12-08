import type { RequestHandler } from "express";
import multer from "multer";
import { sendInvalid } from "../../http/invalid-input.js";
import { MAX_UPLOAD_BYTES } from "./json-file.js";

export type UploadedFiles = Partial<Record<"lockfile" | "manifest", Express.Multer.File[]>>;

/**
 * Reads the multipart body of a scan upload into memory: one `lockfile` and at most one
 * `manifest`, each up to 5 MB, and nothing else. Files are never written to disk.
 * Use it after the ownership check, so other users' uploads are not even read.
 */
export function receiveUpload(): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    // Browsers send the file name as raw UTF-8; busboy's default would garble "✓.json".
    defParamCharset: "utf8",
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 2, fields: 0, fieldNameSize: 100 },
  }).fields([
    { name: "lockfile", maxCount: 1 },
    { name: "manifest", maxCount: 1 },
  ]);

  return (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) return next();
      if (!(err instanceof multer.MulterError)) {
        // busboy: truncated body, missing boundary, malformed headers. Memory storage
        // has no other way to fail, so this is the client's request.
        return sendInvalid(res, [{ field: "body", message: "The upload was incomplete. Try again." }]);
      }
      const field = err.field ?? "body";
      switch (err.code) {
        case "LIMIT_FILE_SIZE":
          return sendInvalid(res, [{ field, message: "This file is over the 5 MB limit." }], 413, "File too large");
        case "LIMIT_FIELD_COUNT":
        case "LIMIT_FIELD_KEY":
        case "LIMIT_FIELD_VALUE":
          return sendInvalid(res, [{ field: "body", message: "Send files only." }]);
        default: // LIMIT_UNEXPECTED_FILE, LIMIT_FILE_COUNT, LIMIT_PART_COUNT, MISSING_FIELD_NAME
          return sendInvalid(res, [
            { field, message: "Send one package-lock.json (lockfile) and at most one package.json (manifest)." },
          ]);
      }
    });
  };
}

/** The file name to show in the scan history: no control characters, at most 255 characters. */
export function displayFileName(originalname: string): string {
  const clean = originalname.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return clean.slice(-255) || "package-lock.json";
}
