export const MAX_PIXEL_COUNT = 100_000_000; // 100 Megapixels decompression bomb protection
export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200 Megabytes max file size limit

// Magic Numbers / File Signatures for format verification
export const MAGIC_NUMBERS: Record<string, { signature: number[]; offset: number }> = {
  jpeg: { signature: [0xFF, 0xD8, 0xFF], offset: 0 },
  png: { signature: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], offset: 0 },
  gif: { signature: [0x47, 0x49, 0x46, 0x38], offset: 0 }, // "GIF8"
  bmp: { signature: [0x42, 0x4D], offset: 0 }, // "BM"
  ico: { signature: [0x00, 0x00, 0x01, 0x00], offset: 0 },
  tiff_le: { signature: [0x49, 0x49, 0x2A, 0x00], offset: 0 }, // "II*" (Little Endian)
  tiff_be: { signature: [0x4D, 0x4D, 0x00, 0x2A], offset: 0 }, // "MM*" (Big Endian)
  // WebP has RIFF at 0, and WEBP at 8
  webp: { signature: [0x57, 0x45, 0x42, 0x50], offset: 8 }, // "WEBP"
  // ftyp boxes for modern containers
  heic: { signature: [0x66, 0x74, 0x79, 0x70], offset: 4 }, // "ftyp" (usually HEIC is ftypheic, ftypheix, etc.)
  avif: { signature: [0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], offset: 4 } // "ftypavif" or similar
};

export const FORMAT_LABELS: Record<string, string> = {
  jpeg: 'JPEG / JPG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
  gif: 'GIF (Static)',
  bmp: 'BMP',
  ico: 'ICO (Favicon)',
  tiff: 'TIFF / TIF',
  svg: 'SVG',
  heic: 'HEIC / HEIF'
};
