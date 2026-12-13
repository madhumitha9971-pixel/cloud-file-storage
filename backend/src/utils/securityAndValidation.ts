import crypto from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { s3Client } from "../config/s3.js";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";

export const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
  "application/zip",
]);

export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[/\\]/).pop() || "file";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_{2,}/g, "_");
  return cleaned.slice(0, 120) || "file";
}

export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export async function verifyS3MagicBytes(s3Key: string, claimedMime: string): Promise<boolean> {
  if (claimedMime === "text/plain") return true;
  const res = await s3Client.send(
    new GetObjectCommand({
      Bucket: env.S3_BUCKET_NAME,
      Key: s3Key,
      Range: "bytes=0-4095",
    })
  );
  if (!res.Body) return false;
  const bytes = await res.Body.transformToByteArray();
  const detected = await fileTypeFromBuffer(bytes);
  if (!detected) return false;
  return detected.mime === claimedMime;
}
