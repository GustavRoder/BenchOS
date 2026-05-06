type ImageSourceInfo = {
  fileName?: string;
  mimeType?: string | null;
};

function looksLikeHeic(source: ImageSourceInfo) {
  const mimeType = source.mimeType?.toLowerCase() ?? "";
  if (mimeType === "image/heic" || mimeType === "image/heif") return true;
  return /\.(heic|heif)$/i.test(source.fileName ?? "");
}

function getBaseFileName(fileName?: string) {
  if (!fileName) return "image";
  return fileName.replace(/\.[^.]+$/, "") || "image";
}

export function isHeicImage(source: ImageSourceInfo) {
  return looksLikeHeic(source);
}

export async function convertHeicBlobToPngBlob(blob: Blob): Promise<Blob> {
  const { default: heic2any } = await import("heic2any");
  const converted = await heic2any({
    blob,
    toType: "image/png",
    quality: 1,
  });
  if (Array.isArray(converted)) {
    const first = converted[0];
    if (!first) {
      throw new Error("HEIC conversion returned no output.");
    }
    return first;
  }
  return converted;
}

export async function convertHeicFileToPngFile(file: File): Promise<File> {
  if (!looksLikeHeic({ fileName: file.name, mimeType: file.type })) return file;
  const converted = await convertHeicBlobToPngBlob(file);
  const baseName = getBaseFileName(file.name);
  return new File([converted], `${baseName}.png`, {
    type: "image/png",
    lastModified: file.lastModified,
  });
}
