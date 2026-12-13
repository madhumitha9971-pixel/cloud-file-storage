import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  CLIENT_URL: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  COOKIE_DOMAIN: z.string().optional(),
  AWS_REGION: z.string().default("ap-south-1"),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  S3_BUCKET_NAME: z.string().min(1),
  PRESIGN_UPLOAD_TTL_SEC: z.coerce.number().default(120),
  PRESIGN_DOWNLOAD_TTL_SEC: z.coerce.number().default(300),
  MAX_FILE_SIZE_BYTES: z.coerce.number().default(52428800),
  DEFAULT_QUOTA_BYTES: z.coerce.number().default(1073741824),
  VIRUS_SCAN_WEBHOOK_URL: z.string().optional(),
});

export const env = envSchema.parse(process.env);
