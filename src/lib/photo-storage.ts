// ============================================================
// PhoneShop Pro - Safe Disk Storage for Repair Photos
// Persists images under uploads/repairs/<repairId>/<uuid>.<ext>
// instead of embedding large base64 blobs in SQLite rows.
// ============================================================

import { randomUUID } from "crypto";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import { join, resolve } from "path";

const UPLOADS_ROOT = resolve(process.cwd(), "uploads", "repairs");
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB max per photo

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function sanitizeSegment(seg: string): string {
  const clean = seg.replace(/[^a-zA-Z0-9._-]/g, "");
  if (!clean || clean.includes("..")) {
    throw new Error("INVALID_PATH");
  }
  return clean;
}

export async function saveRepairPhotoFromDataUrl(repairId: string, dataUrl: string): Promise<string> {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error("INVALID_IMAGE_FORMAT");
  }
  const mime = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mime];
  if (!ext) {
    throw new Error("UNSUPPORTED_IMAGE_TYPE");
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("IMAGE_TOO_LARGE");
  }

  const safeRepairId = sanitizeSegment(repairId);
  const dir = join(UPLOADS_ROOT, safeRepairId);
  await mkdir(dir, { recursive: true });
  const filename = `${randomUUID()}.${ext}`;
  const fullPath = join(dir, filename);
  await writeFile(fullPath, buffer);

  return `/api/uploads/repairs/${safeRepairId}/${filename}`;
}

export async function readRepairPhotoFile(repairId: string, filename: string): Promise<{ buffer: Buffer; mime: string } | null> {
  try {
    const safeRepairId = sanitizeSegment(repairId);
    const safeFile = sanitizeSegment(filename);
    const ext = safeFile.split(".").pop()?.toLowerCase() ?? "";
    const mime = EXT_TO_MIME[ext];
    if (!mime) return null;
    const fullPath = resolve(UPLOADS_ROOT, safeRepairId, safeFile);
    if (!fullPath.startsWith(UPLOADS_ROOT)) return null;
    const buffer = await readFile(fullPath);
    return { buffer, mime };
  } catch {
    return null;
  }
}

export async function deleteRepairPhotoFile(urlPath: string): Promise<void> {
  const prefix = "/api/uploads/repairs/";
  if (!urlPath.startsWith(prefix)) return;
  const rest = urlPath.slice(prefix.length).split("/");
  if (rest.length !== 2) return;
  try {
    const safeRepairId = sanitizeSegment(rest[0]);
    const safeFile = sanitizeSegment(rest[1]);
    const fullPath = resolve(UPLOADS_ROOT, safeRepairId, safeFile);
    if (!fullPath.startsWith(UPLOADS_ROOT)) return;
    await unlink(fullPath);
  } catch {
    // ignore missing file on disk
  }
}
