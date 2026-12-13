import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { z } from "zod";
import argon2 from "argon2";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { prisma } from "./config/prisma.js";
import {
  clearAuthCookies,
  errorHandler,
  issueCsrf,
  requireAuth,
  requireRole,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  verifyCsrf,
  AuthUser,
} from "./middleware/security.js";
import {
  accessShareLink,
  completeFileUpload,
  createShareLink,
  getPresignedFileAccess,
  initFileUpload,
  recordAudit,
} from "./services/storageAndShareService.js";
import { sha256 } from "./utils/securityAndValidation.js";
import { s3Client } from "./config/s3.js";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { AuditAction, SharePermission } from "@prisma/client";

const app = express();

app.use(pinoHttp({ logger }));
app.use(helmet());
app.use(
  cors({
    origin: [env.CLIENT_URL],
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 150,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.use(
  "/api/v1/docs",
  swaggerUi.serve,
  swaggerUi.setup({
    openapi: "3.0.0",
    info: { title: "Cloud File Storage API", version: "1.0.0" },
    paths: {
      "/api/v1/health": { get: { summary: "Health check" } },
      "/api/v1/auth/register": { post: { summary: "Register user" } },
      "/api/v1/auth/login": { post: { summary: "Login user" } },
      "/api/v1/files/upload-url": { post: { summary: "Request S3 presigned upload URL" } },
      "/api/v1/files/{id}/complete": { post: { summary: "Verify & finalize upload" } },
      "/api/v1/files/{id}/access-url": { get: { summary: "Get presigned view/download URL" } },
    },
  })
);

app.get("/api/v1/health", (_req, res) => res.json({ status: "ok" }));
app.get("/api/v1/auth/csrf", issueCsrf);
app.use(verifyCsrf);

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

app.post("/api/v1/auth/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { email: parsed.email.toLowerCase() } });
    if (exists) return res.status(409).json({ error: "Email already registered" });

    const user = await prisma.user.create({
      data: {
        name: parsed.name,
        email: parsed.email.toLowerCase(),
        passwordHash: await argon2.hash(parsed.password),
        quotaBytes: BigInt(env.DEFAULT_QUOTA_BYTES),
      },
    });

    await recordAudit(AuditAction.AUTH_REGISTER, user.id, user.id, { email: user.email }, req.ip);
    res.status(201).json({ id: user.id, email: user.email, name: user.name });
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/auth/login", async (req, res, next) => {
  try {
    const { email, password } = z
      .object({ email: z.string().email(), password: z.string().min(1) })
      .parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || !(await argon2.verify(user.passwordHash, password))) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const accessToken = await signAccessToken({ id: user.id, email: user.email, role: user.role });
    const refreshToken = await signRefreshToken(user.id);
    await prisma.refreshToken.create({
      data: {
        tokenHash: sha256(refreshToken),
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      },
    });

    setAuthCookies(res, accessToken, refreshToken);
    await recordAudit(AuditAction.AUTH_LOGIN, user.id, user.id, undefined, req.ip);
    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      quotaBytes: user.quotaBytes.toString(),
      usedBytes: user.usedBytes.toString(),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/auth/logout", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const rawRefresh = req.cookies?.refresh_token;
    if (rawRefresh) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256(rawRefresh) },
        data: { revokedAt: new Date() },
      });
    }
    clearAuthCookies(res);
    await recordAudit(AuditAction.AUTH_LOGOUT, u.id, u.id, undefined, req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get("/api/v1/auth/me", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const user = await prisma.user.findUnique({ where: { id: u.id } });
    if (!user) return res.status(404).json({ error: "Not found" });
    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      quotaBytes: user.quotaBytes.toString(),
      usedBytes: user.usedBytes.toString(),
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/v1/folders", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const parentId = typeof req.query.parentId === "string" && req.query.parentId ? req.query.parentId : null;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const folders = await prisma.folder.findMany({
      where: {
        ownerId: u.id,
        ...(q ? { name: { contains: q, mode: "insensitive" } } : { parentId }),
      },
      orderBy: { createdAt: "desc" },
    });

    const files = await prisma.fileItem.findMany({
      where: {
        isCompleted: true,
        OR: [{ ownerId: u.id }, { shares: { some: { sharedWithId: u.id } } }],
        ...(q ? { name: { contains: q, mode: "insensitive" } } : { ownerId: u.id, folderId: parentId }),
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      folders,
      files: files.map((f) => ({ ...f, sizeBytes: f.sizeBytes.toString() })),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/folders", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const { name, parentId } = z
      .object({ name: z.string().min(1).max(80), parentId: z.string().uuid().nullable().optional() })
      .parse(req.body);

    const folder = await prisma.folder.create({
      data: { name: sanitizeOrTrim(name), ownerId: u.id, parentId: parentId ?? null },
    });
    await recordAudit(AuditAction.FOLDER_CREATE, u.id, folder.id, { name: folder.name }, req.ip);
    res.status(201).json(folder);
  } catch (err) {
    next(err);
  }
});

function sanitizeOrTrim(s: string) {
  return s.replace(/[<>]/g, "").trim();
}

app.post("/api/v1/files/upload-url", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const body = z
      .object({
        name: z.string().min(1).max(160),
        mimeType: z.string().min(1),
        sizeBytes: z.number().int().positive(),
        folderId: z.string().uuid().nullable().optional(),
      })
      .parse(req.body);

    const out = await initFileUpload({ ...body, userId: u.id, ip: req.ip });
    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/files/:id/complete", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const out = await completeFileUpload(req.params.id, u.id, req.ip);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.get("/api/v1/files/:id/access-url", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const mode = req.query.mode === "download" ? "download" : "view";
    const out = await getPresignedFileAccess({
      fileId: req.params.id,
      userId: u.id,
      role: u.role,
      mode,
      ip: req.ip,
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.delete("/api/v1/files/:id", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const file = await prisma.fileItem.findUnique({ where: { id: req.params.id } });
    if (!file || (file.ownerId !== u.id && u.role !== "ADMIN")) {
      return res.status(404).json({ error: "File not found" });
    }

    await s3Client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: file.s3Key }));
    await prisma.$transaction([
      prisma.fileItem.delete({ where: { id: file.id } }),
      ...(file.isCompleted
        ? [
            prisma.user.update({
              where: { id: file.ownerId },
              data: { usedBytes: { decrement: file.sizeBytes } },
            }),
          ]
        : []),
    ]);

    await recordAudit(AuditAction.FILE_DELETE, u.id, file.id, { name: file.name }, req.ip);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/files/:id/shares", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const { email, permission } = z
      .object({
        email: z.string().email(),
        permission: z.nativeEnum(SharePermission),
      })
      .parse(req.body);

    const file = await prisma.fileItem.findUnique({ where: { id: req.params.id } });
    if (!file || file.ownerId !== u.id) return res.status(404).json({ error: "File not found" });

    const target = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "Target user not found" });

    const share = await prisma.fileShare.upsert({
      where: { fileId_sharedWithId: { fileId: file.id, sharedWithId: target.id } },
      update: { permission },
      create: { fileId: file.id, sharedWithId: target.id, permission },
    });

    await recordAudit(
      AuditAction.FILE_SHARE_USER,
      u.id,
      file.id,
      { sharedWith: target.email, permission },
      req.ip
    );
    res.status(201).json(share);
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/files/:id/links", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const body = z
      .object({
        permission: z.nativeEnum(SharePermission).default(SharePermission.VIEW),
        expiresInHours: z.number().int().min(1).max(720).default(24),
        password: z.string().min(4).max(64).optional(),
      })
      .parse(req.body);

    const link = await createShareLink({ ...body, fileId: req.params.id, userId: u.id, ip: req.ip });
    res.status(201).json(link);
  } catch (err) {
    next(err);
  }
});

app.delete("/api/v1/links/:linkId", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const link = await prisma.shareLink.findUnique({ where: { id: req.params.linkId } });
    if (!link || link.createdById !== u.id) return res.status(404).json({ error: "Link not found" });
    await prisma.shareLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
    await recordAudit(AuditAction.FILE_SHARE_LINK_REVOKE, u.id, link.id, undefined, req.ip);
    res.json({ revoked: true });
  } catch (err) {
    next(err);
  }
});

app.post("/api/v1/public/links/:token/access", async (req, res, next) => {
  try {
    const { password } = z.object({ password: z.string().optional() }).parse(req.body ?? {});
    const out = await accessShareLink(req.params.token, password);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.get("/api/v1/activity", requireAuth, async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const logs = await prisma.auditLog.findMany({
      where: { actorId: u.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/v1/admin/users/:id/quota", requireAuth, requireRole("ADMIN"), async (req, res, next) => {
  try {
    const u = (req as Request & { user: AuthUser }).user;
    const { quotaBytes } = z.object({ quotaBytes: z.number().int().positive() }).parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: { quotaBytes: BigInt(quotaBytes) },
    });
    await recordAudit(AuditAction.QUOTA_UPDATE, u.id, updated.id, { quotaBytes }, req.ip);
    res.json({ id: updated.id, quotaBytes: updated.quotaBytes.toString() });
  } catch (err) {
    next(err);
  }
});

app.use(errorHandler);

export default app;
