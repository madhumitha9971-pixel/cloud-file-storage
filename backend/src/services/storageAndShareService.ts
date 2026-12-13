import argon2 from "argon2";
import {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AuditAction, SharePermission } from "@prisma/client";
import { prisma } from "../config/prisma.js";
import { s3Client } from "../config/s3.js";
import { env } from "../config/env.js";
import {
  ALLOWED_MIME_TYPES,
  randomToken,
  sanitizeFilename,
  sha256,
  verifyS3MagicBytes,
} from "../utils/securityAndValidation.js";

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export async function recordAudit(
  action: AuditAction,
  actorId?: string,
  targetId?: string,
  meta?: Record<string, unknown>,
  ipAddress?: string
) {
  await prisma.auditLog.create({
    data: { action, actorId, targetId, meta: meta as never, ipAddress },
  });
}

export async function initFileUpload(params: {
  userId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  folderId?: string | null;
  ip?: string;
}) {
  if (!ALLOWED_MIME_TYPES.has(params.mimeType)) {
    throw httpError(400, "Unsupported file type");
  }
  if (params.sizeBytes <= 0 || params.sizeBytes > env.MAX_FILE_SIZE_BYTES) {
    throw httpError(400, "File size exceeds allowed limit");
  }

  const user = await prisma.user.findUnique({ where: { id: params.userId } });
  if (!user) throw httpError(404, "User not found");

  if (user.usedBytes + BigInt(params.sizeBytes) > user.quotaBytes) {
    throw httpError(409, "Storage quota exceeded");
  }

  if (params.folderId) {
    const folder = await prisma.folder.findFirst({
      where: { id: params.folderId, ownerId: params.userId },
    });
    if (!folder) throw httpError(404, "Folder not found");
  }

  const safeName = sanitizeFilename(params.name);
  const file = await prisma.fileItem.create({
    data: {
      name: safeName,
      s3Key: "pending",
      mimeType: params.mimeType,
      sizeBytes: BigInt(params.sizeBytes),
      ownerId: params.userId,
      folderId: params.folderId ?? null,
    },
  });

  const s3Key = `users/${params.userId}/${file.id}-${safeName}`;
  await prisma.fileItem.update({ where: { id: file.id }, data: { s3Key } });

  const uploadUrl = await getSignedUrl(
    s3Client,
    new PutObjectCommand({
      Bucket: env.S3_BUCKET_NAME,
      Key: s3Key,
      ContentType: params.mimeType,
      ContentLength: params.sizeBytes,
    }),
    { expiresIn: env.PRESIGN_UPLOAD_TTL_SEC }
  );

  await recordAudit(
    AuditAction.FILE_UPLOAD_INIT,
    params.userId,
    file.id,
    { name: safeName, sizeBytes: params.sizeBytes },
    params.ip
  );

  return { fileId: file.id, uploadUrl, expiresInSec: env.PRESIGN_UPLOAD_TTL_SEC };
}

export async function completeFileUpload(fileId: string, userId: string, ip?: string) {
  const file = await prisma.fileItem.findUnique({ where: { id: fileId } });
  if (!file || file.ownerId !== userId) throw httpError(404, "File not found");
  if (file.isCompleted) return { status: "ALREADY_COMPLETED", fileId: file.id };

  const head = await s3Client.send(
    new HeadObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: file.s3Key })
  );
  const actualSize = BigInt(head.ContentLength ?? 0);
  if (actualSize <= 0n || actualSize > BigInt(env.MAX_FILE_SIZE_BYTES)) {
    throw httpError(400, "Invalid uploaded file size");
  }

  const validMagic = await verifyS3MagicBytes(file.s3Key, file.mimeType);
  if (!validMagic) {
    await s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: file.s3Key }));
    await prisma.fileItem.delete({ where: { id: file.id } });
    throw httpError(400, "File content does not match declared type");
  }

  await prisma.$transaction([
    prisma.fileItem.update({
      where: { id: file.id },
      data: { isCompleted: true, sizeBytes: actualSize, scanStatus: "CLEAN" },
    }),
    prisma.user.update({
      where: { id: userId },
      data: { usedBytes: { increment: actualSize } },
    }),
  ]);

  if (env.VIRUS_SCAN_WEBHOOK_URL) {
    fetch(env.VIRUS_SCAN_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId: file.id, s3Key: file.s3Key, bucket: env.S3_BUCKET_NAME }),
    }).catch(() => {});
  }

  await recordAudit(AuditAction.FILE_UPLOAD_COMPLETE, userId, file.id, { name: file.name }, ip);
  return { fileId: file.id, scanStatus: "CLEAN" };
}

export async function getPresignedFileAccess(params: {
  fileId: string;
  userId: string;
  role: "USER" | "ADMIN";
  mode: "view" | "download";
  ip?: string;
}) {
  const file = await prisma.fileItem.findUnique({
    where: { id: params.fileId },
    include: { shares: true },
  });
  if (!file || !file.isCompleted) throw httpError(404, "File not found");

  const isOwner = file.ownerId === params.userId || params.role === "ADMIN";
  const share = file.shares.find((s) => s.sharedWithId === params.userId);
  if (!isOwner && !share) throw httpError(403, "Access denied");
  if (!isOwner && params.mode === "download" && share?.permission !== SharePermission.DOWNLOAD) {
    throw httpError(403, "Download permission not granted");
  }

  const url = await getSignedUrl(
    s3Client,
    new GetObjectCommand({
      Bucket: env.S3_BUCKET_NAME,
      Key: file.s3Key,
      ResponseContentDisposition:
        params.mode === "download" ? `attachment; filename="${file.name}"` : "inline",
    }),
    { expiresIn: env.PRESIGN_DOWNLOAD_TTL_SEC }
  );

  await recordAudit(
    params.mode === "download" ? AuditAction.FILE_DOWNLOAD : AuditAction.FILE_VIEW,
    params.userId,
    file.id,
    { mode: params.mode },
    params.ip
  );

  return { url, mimeType: file.mimeType, name: file.name, expiresInSec: env.PRESIGN_DOWNLOAD_TTL_SEC };
}

export async function createShareLink(params: {
  fileId: string;
  userId: string;
  permission: SharePermission;
  expiresInHours: number;
  password?: string;
  ip?: string;
}) {
  const file = await prisma.fileItem.findUnique({ where: { id: params.fileId } });
  if (!file || file.ownerId !== params.userId) throw httpError(404, "File not found");

  const rawToken = randomToken(24);
  const tokenHash = sha256(rawToken);
  const passwordHash = params.password ? await argon2.hash(params.password) : null;
  const expiresAt = new Date(Date.now() + params.expiresInHours * 3600 * 1000);

  const link = await prisma.shareLink.create({
    data: {
      tokenHash,
      fileId: file.id,
      createdById: params.userId,
      permission: params.permission,
      passwordHash,
      expiresAt,
    },
  });

  await recordAudit(
    AuditAction.FILE_SHARE_LINK_CREATE,
    params.userId,
    file.id,
    { linkId: link.id, expiresAt },
    params.ip
  );

  return { id: link.id, token: rawToken, expiresAt };
}

export async function accessShareLink(token: string, password?: string) {
  const link = await prisma.shareLink.findUnique({
    where: { tokenHash: sha256(token) },
    include: { file: true },
  });
  if (!link || link.revokedAt || link.expiresAt < new Date() || !link.file.isCompleted) {
    throw httpError(404, "Link invalid or expired");
  }
  if (link.passwordHash) {
    if (!password) throw httpError(401, "Password required");
    const ok = await argon2.verify(link.passwordHash, password);
    if (!ok) throw httpError(401, "Invalid link password");
  }

  const url = await getSignedUrl(
    s3Client,
    new GetObjectCommand({
      Bucket: env.S3_BUCKET_NAME,
      Key: link.file.s3Key,
      ResponseContentDisposition:
        link.permission === SharePermission.DOWNLOAD
          ? `attachment; filename="${link.file.name}"`
          : "inline",
    }),
    { expiresIn: 180 }
  );

  return {
    url,
    name: link.file.name,
    mimeType: link.file.mimeType,
    permission: link.permission,
  };
}
