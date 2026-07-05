/**
 * Helper utilities for working with ImageData, ArrayBuffer, Blobs, and OffscreenCanvas in Web Workers.
 */

/**
 * Decodes an ArrayBuffer using native browser createImageBitmap.
 * Suitable for formats natively supported by the browser (JPEG, PNG, WebP, BMP, GIF).
 */
export async function decodeNatively(buffer: ArrayBuffer, mimeType: string): Promise<ImageData> {
  const blob = new Blob([buffer], { type: mimeType });
  const bitmap = await createImageBitmap(blob);
  
  const width = bitmap.width;
  const height = bitmap.height;
  
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('OffscreenCanvas 2D context oluşturulamadı.');
  }
  
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close(); // free memory
  
  return ctx.getImageData(0, 0, width, height);
}

/**
 * Encodes an ImageData object into a native image format (PNG, JPEG, WebP) using OffscreenCanvas.
 * Note: AVIF and MozJPEG might be superior using WASM, but this is a solid fallback or default for BMP/PNG.
 */
export async function encodeNatively(imageData: ImageData, format: 'jpeg' | 'png' | 'webp', quality: number): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(imageData.width, imageData.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('OffscreenCanvas 2D context oluşturulamadı.');
  }
  
  ctx.putImageData(imageData, 0, 0);
  
  const mimeMap = {
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp'
  };
  
  const blob = await canvas.convertToBlob({
    type: mimeMap[format],
    quality: format === 'png' ? undefined : quality / 100
  });
  
  return await blob.arrayBuffer();
}

/**
 * Custom BMP encoder since OffscreenCanvas convertToBlob might not support image/bmp in all browsers.
 * Encodes ImageData to a standard uncompressed 24-bit BMP file.
 */
export function encodeBmp(imageData: ImageData): ArrayBuffer {
  const { width, height, data } = imageData;
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelDataSize = rowSize * height;
  const fileSize = 54 + pixelDataSize;
  
  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  
  // BMP Header
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4D); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true); // reserved
  view.setUint32(10, 54, true); // offset to pixel data
  
  // DIB Header (BITMAPINFOHEADER)
  view.setUint32(14, 40, true); // header size
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive means bottom-up
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bits per pixel (24-bit RGB)
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelDataSize, true);
  view.setInt32(38, 2835, true); // horizontal resolution (72 DPI)
  view.setInt32(42, 2835, true); // vertical resolution (72 DPI)
  view.setUint32(46, 0, true); // colors in palette
  view.setUint32(50, 0, true); // important colors
  
  // Write pixel data (bottom-up, BGR format)
  let offset = 54;
  for (let y = height - 1; y >= 0; y--) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + x * 4;
      const r = data[pixelOffset];
      const g = data[pixelOffset + 1];
      const b = data[pixelOffset + 2];
      
      u8[offset++] = b;
      u8[offset++] = g;
      u8[offset++] = r;
    }
    // Row padding
    const padding = rowSize - (width * 3);
    for (let p = 0; p < padding; p++) {
      u8[offset++] = 0;
    }
  }
  
  return buffer;
}
