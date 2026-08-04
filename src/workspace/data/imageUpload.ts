import { putAssetBlob, THUMBNAIL_SUFFIX } from './assetStore';

/**
 * Image upload pipeline (Nominal Data brief §4.1): validate type and size,
 * read intrinsic dimensions, hash the content, store the original plus a
 * generated thumbnail, and hand back everything an `ImageValue` needs.
 *
 * A rejected upload always returns a reason rather than throwing — the
 * brief is explicit that a bad upload must "surface a clear error, never a
 * silent failure", so the caller is never left guessing why nothing happened.
 */

export const ACCEPTED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

/** Configurable per brief §4.1; not exposed as a setting yet, but isolated here so it can be. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export const THUMBNAIL_MAX_DIMENSION = 160;

export type ImageUploadResult =
  | {
      ok: true;
      assetId: string;
      fileName: string;
      mimeType: string;
      width: number;
      height: number;
      byteSize: number;
      contentHash: string;
    }
  | { ok: false; error: string };

function randomAssetId(): string {
  return `asset-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
}

async function hashBlob(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function makeThumbnail(bitmap: ImageBitmap, mimeType: string): Promise<Blob> {
  const scale = Math.min(1, THUMBNAIL_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  // SVG has no lossy raster encoding to target; a PNG thumbnail renders it consistently.
  const outputType = mimeType === 'image/svg+xml' ? 'image/png' : mimeType;
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Thumbnail encoding failed.'))),
      outputType,
      0.85,
    );
  });
}

export async function uploadImageFile(file: File): Promise<ImageUploadResult> {
  if (!ACCEPTED_IMAGE_MIME_TYPES.includes(file.type)) {
    return {
      ok: false,
      error: `"${file.name}" is ${file.type === '' ? 'not a recognized image type' : `a ${file.type} file`}. Only PNG, JPEG, WEBP, and SVG are accepted.`,
    };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: `"${file.name}" is ${(file.size / 1_048_576).toFixed(1)} MB, over the ${(MAX_IMAGE_BYTES / 1_048_576).toFixed(0)} MB limit.`,
    };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, error: `"${file.name}" could not be read as an image.` };
  }

  try {
    const assetId = randomAssetId();
    const contentHash = await hashBlob(file);
    await putAssetBlob(assetId, file);
    try {
      const thumbnail = await makeThumbnail(bitmap, file.type);
      await putAssetBlob(`${assetId}${THUMBNAIL_SUFFIX}`, thumbnail);
    } catch {
      // The thumbnail is a rendering nicety, not the record — the upload
      // above already succeeded and must not be reported as a failure.
    }
    return {
      ok: true,
      assetId,
      fileName: file.name,
      mimeType: file.type,
      width: bitmap.width,
      height: bitmap.height,
      byteSize: file.size,
      contentHash,
    };
  } finally {
    bitmap.close();
  }
}
