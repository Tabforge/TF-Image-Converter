import { MAX_PIXEL_COUNT } from '../constants';
import { SupportedInputFormat } from '../types';

/**
 * Parses image headers to extract dimensions without full decoding.
 * Prevents decompression bombs (Memory exhaustion attacks).
 */
export async function checkDecompressionBomb(file: File, format: SupportedInputFormat): Promise<{ safe: boolean; width: number; height: number; error?: string }> {
  // Read first 128 bytes (sufficient for header metadata of JPEG, PNG, GIF, BMP, WebP, ICO)
  const headerBuffer = await readFileHeader(file, 128);
  const bytes = new Uint8Array(headerBuffer);

  try {
    let width = 0;
    let height = 0;

    switch (format) {
      case 'png':
        ({ width, height } = parsePngDimensions(bytes));
        break;
      case 'jpeg':
        // JPEG headers might need more bytes if App data is large, read 64KB for safety
        const jpegLargeBuffer = await readFileHeader(file, 65536);
        ({ width, height } = parseJpegDimensions(new Uint8Array(jpegLargeBuffer)));
        break;
      case 'gif':
        ({ width, height } = parseGifDimensions(bytes));
        break;
      case 'bmp':
        ({ width, height } = parseBmpDimensions(bytes));
        break;
      case 'ico':
        ({ width, height } = parseIcoDimensions(bytes));
        break;
      case 'webp':
        ({ width, height } = parseWebpDimensions(bytes));
        break;
      case 'svg':
        ({ width, height } = parseSvgDimensions(await file.text()));
        break;
      default:
        // For AVIF, HEIC, TIFF, we will read the dimensions safely inside the worker.
        // Worker will check the dimensions immediately after decoding/parsing metadata
        // before allocating major memory buffer.
        return { safe: true, width: 0, height: 0 };
    }

    const pixels = width * height;
    if (pixels > MAX_PIXEL_COUNT) {
      return {
        safe: false,
        width,
        height,
        error: `Decompression Bomb Koruması: Görsel boyutu (${width}x${height} = ${(pixels / 1_000_000).toFixed(1)}MP) çok büyük. Maksimum limit 100 Megapikseldir.`
      };
    }

    return { safe: true, width, height };
  } catch (err) {
    // If we fail to parse dimensions (e.g. malformed header), we do not block the file
    // but the decoder will fail gracefully inside the Worker.
    console.warn('Görsel boyutları başlıktan okunamadı:', err);
    return { safe: true, width: 0, height: 0 };
  }
}

function readFileHeader(file: File, bytesCount: number): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result instanceof ArrayBuffer) resolve(e.target.result);
      else reject(new Error('Dosya okunamadı.'));
    };
    reader.onerror = () => reject(new Error('Dosya okuma hatası.'));
    reader.readAsArrayBuffer(file.slice(0, bytesCount));
  });
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } {
  // PNG IHDR chunk starts at byte 12. Width (4 bytes) at 16, Height (4 bytes) at 20. Big Endian.
  if (bytes.length < 24) throw new Error('Yetersiz veri');
  const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
  const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
  return { width, height };
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } {
  // Find Start of Frame markers: FF C0, FF C1, FF C2, FF C3, FF C5, FF C6, FF C7, FF C9, FF CA, FF CB, FF CD, FF CE, FF CF
  let i = 2; // skip SOI (FF D8)
  const len = bytes.length;

  while (i < len - 8) {
    if (bytes[i] === 0xFF) {
      const marker = bytes[i + 1];
      // Check SOF markers (SOF0 = 0xC0, SOF2 = 0xC2 are most common)
      if ((marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC5 && marker <= 0xC7) || 
          (marker >= 0xC9 && marker <= 0xCB) || (marker >= 0xCD && marker <= 0xCF)) {
        // Height is at offset + 5 (2 bytes), Width at offset + 7 (2 bytes)
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        return { width, height };
      }
      // Skip segment
      const segmentLength = (bytes[i + 2] << 8) | bytes[i + 3];
      i += 2 + segmentLength;
    } else {
      i++;
    }
  }
  throw new Error('JPEG SOF markörü bulunamadı');
}

function parseGifDimensions(bytes: Uint8Array): { width: number; height: number } {
  // Logical Screen Descriptor starts at byte 6. Width (2 bytes), Height (2 bytes). Little Endian.
  if (bytes.length < 10) throw new Error('Yetersiz veri');
  const width = bytes[6] | (bytes[7] << 8);
  const height = bytes[8] | (bytes[9] << 8);
  return { width, height };
}

function parseBmpDimensions(bytes: Uint8Array): { width: number; height: number } {
  // DIB Header starts at byte 14. Width (4 bytes) at 18, Height (4 bytes) at 22. Little Endian.
  if (bytes.length < 26) throw new Error('Yetersiz veri');
  const width = bytes[18] | (bytes[19] << 8) | (bytes[20] << 16) | (bytes[21] << 24);
  // BMP height can be negative (indicates top-down bitmap)
  let height = bytes[22] | (bytes[23] << 8) | (bytes[24] << 16) | (bytes[25] << 24);
  height = Math.abs(height);
  return { width, height };
}

function parseIcoDimensions(bytes: Uint8Array): { width: number; height: number } {
  // Directory entry starts at byte 6. Width at 6, Height at 7. 0 means 256.
  if (bytes.length < 8) throw new Error('Yetersiz veri');
  let width = bytes[6];
  let height = bytes[7];
  if (width === 0) width = 256;
  if (height === 0) height = 256;
  return { width, height };
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } {
  // RIFF container. Check chunk brand at byte 12.
  if (bytes.length < 30) throw new Error('Yetersiz veri');
  const format = String.fromCharCode(...bytes.slice(12, 16));

  if (format === 'VP8 ') {
    // Lossy WebP. Width (2 bytes) at offset 26, Height (2 bytes) at offset 28. Little Endian.
    const width = bytes[26] | (bytes[27] << 8);
    const height = bytes[28] | (bytes[29] << 8);
    return { width, height };
  } else if (format === 'VP8L') {
    // Lossless WebP. Starts at byte 15. Width (14 bits) and Height (14 bits) packed.
    // Width = (byte21 & 0x3F) << 8 | byte20 + 1
    // Height = (byte23 & 0x0F) << 10 | byte22 << 2 | (byte21 & 0xC0) >> 6 + 1
    const b0 = bytes[20];
    const b1 = bytes[21];
    const b2 = bytes[22];
    const b3 = bytes[23];
    const width = ((b1 & 0x3F) << 8 | b0) + 1;
    const height = (((b3 & 0xF) << 10 | b2 << 2 | (b1 & 0xC0) >> 6) & 0x3FFF) + 1;
    return { width, height };
  } else if (format === 'VP8X') {
    // Extended WebP. Width (3 bytes) at offset 24, Height (3 bytes) at offset 27. Little Endian.
    const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
    const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
    return { width, height };
  }
  throw new Error('Desteklenmeyen WebP formatı');
}

function parseSvgDimensions(text: string): { width: number; height: number } {
  // Simple regex parser for <svg width="..." height="..."> or viewBox="..."
  const svgTagMatch = text.match(/<svg([^>]+)>/i);
  if (!svgTagMatch) throw new Error('SVG etiketi bulunamadı');

  const svgContent = svgTagMatch[1];
  const widthMatch = svgContent.match(/width=["']([^"']+)["']/i);
  const heightMatch = svgContent.match(/height=["']([^"']+)["']/i);
  
  let width = 0;
  let height = 0;

  if (widthMatch && heightMatch) {
    width = parseInt(widthMatch[1], 10);
    height = parseInt(heightMatch[1], 10);
  }

  // Fallback to viewBox
  if (isNaN(width) || isNaN(height) || width === 0 || height === 0) {
    const viewBoxMatch = svgContent.match(/viewBox=["']([^"']+)["']/i);
    if (viewBoxMatch) {
      const parts = viewBoxMatch[1].trim().split(/\s+/);
      if (parts.length === 4) {
        width = parseInt(parts[2], 10);
        height = parseInt(parts[3], 10);
      }
    }
  }

  if (isNaN(width) || isNaN(height) || width === 0 || height === 0) {
    // Default fallback if not found or relative %
    return { width: 800, height: 800 };
  }

  return { width, height };
}
