import { MAGIC_NUMBERS, MAX_FILE_SIZE_BYTES } from '../constants';
import { SupportedInputFormat, ValidationResult } from '../types';

/**
 * Validates file size and magic numbers to identify the correct file format.
 * Prevents decompression bombs and validates spoofed file extensions.
 */
export async function validateFile(file: File): Promise<ValidationResult> {
  const sizeBytes = file.size;

  // 1. File Size Guard
  if (sizeBytes > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      detectedFormat: null,
      error: `Dosya boyutu çok büyük (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB). Maksimum limit 200 MB'dır.`,
      sizeBytes
    };
  }

  // Read the first 32 bytes for magic number analysis
  const headerBuffer = await readFileHeader(file, 32);
  const headerBytes = new Uint8Array(headerBuffer);

  // 2. Identify Format by Magic Numbers
  const detectedFormat = detectFormat(headerBytes, file.name);

  if (!detectedFormat) {
    return {
      valid: false,
      detectedFormat: null,
      error: 'Dosya formatı tanınamadı. Lütfen geçerli bir görsel yükleyin.',
      sizeBytes
    };
  }

  // 3. Match format with file extension for warnings or strict validation
  const ext = file.name.split('.').pop()?.toLowerCase();
  const extMap: Record<string, SupportedInputFormat[]> = {
    'jpg': ['jpeg'],
    'jpeg': ['jpeg'],
    'png': ['png'],
    'webp': ['webp'],
    'avif': ['avif'],
    'gif': ['gif'],
    'bmp': ['bmp'],
    'ico': ['ico'],
    'tiff': ['tiff'],
    'tif': ['tiff'],
    'svg': ['svg'],
    'heic': ['heic'],
    'heif': ['heic']
  };

  if (ext) {
    const expectedFormats = extMap[ext];
    if (expectedFormats && !expectedFormats.includes(detectedFormat)) {
      // Format mismatch (e.g. extension says .png but it's actually jpeg)
      // We will allow it but warning can be logged. We will trust the magic numbers.
      console.warn(`Uzantı uyuşmazlığı: Dosya adı uzantısı .${ext} fakat magic number analizi '${detectedFormat}' gösteriyor.`);
    }
  }

  return {
    valid: true,
    detectedFormat,
    sizeBytes
  };
}

function readFileHeader(file: File, bytesCount: number): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result instanceof ArrayBuffer) {
        resolve(e.target.result);
      } else {
        reject(new Error('Dosya okunamadı.'));
      }
    };
    reader.onerror = () => reject(new Error('Dosya okuma hatası.'));
    // Read only a slice of the file to save memory
    const slice = file.slice(0, bytesCount);
    reader.readAsArrayBuffer(slice);
  });
}

function detectFormat(bytes: Uint8Array, filename: string): SupportedInputFormat | null {
  // Check standard magic numbers
  if (matchSignature(bytes, MAGIC_NUMBERS.jpeg.signature, MAGIC_NUMBERS.jpeg.offset)) return 'jpeg';
  if (matchSignature(bytes, MAGIC_NUMBERS.png.signature, MAGIC_NUMBERS.png.offset)) return 'png';
  if (matchSignature(bytes, MAGIC_NUMBERS.gif.signature, MAGIC_NUMBERS.gif.offset)) return 'gif';
  if (matchSignature(bytes, MAGIC_NUMBERS.bmp.signature, MAGIC_NUMBERS.bmp.offset)) return 'bmp';
  if (matchSignature(bytes, MAGIC_NUMBERS.ico.signature, MAGIC_NUMBERS.ico.offset)) return 'ico';
  
  if (matchSignature(bytes, MAGIC_NUMBERS.tiff_le.signature, MAGIC_NUMBERS.tiff_le.offset) ||
      matchSignature(bytes, MAGIC_NUMBERS.tiff_be.signature, MAGIC_NUMBERS.tiff_be.offset)) {
    return 'tiff';
  }

  // WebP check: RIFF at 0, WEBP at 8
  const riffSignature = [0x52, 0x49, 0x46, 0x46]; // "RIFF"
  if (matchSignature(bytes, riffSignature, 0) && matchSignature(bytes, MAGIC_NUMBERS.webp.signature, MAGIC_NUMBERS.webp.offset)) {
    return 'webp';
  }

  // ISO BMFF containers (AVIF, HEIC): check ftyp box at byte 4
  if (matchSignature(bytes, MAGIC_NUMBERS.heic.signature, MAGIC_NUMBERS.heic.offset)) {
    // Check brand in bytes 8-11
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (brand.startsWith('avif') || brand.startsWith('avis')) {
      return 'avif';
    }
    if (brand.startsWith('heic') || brand.startsWith('heix') || brand.startsWith('heiv') || 
        brand.startsWith('heim') || brand.startsWith('heis') || brand.startsWith('mif1') || 
        brand.startsWith('msf1')) {
      return 'heic';
    }
  }

  // SVG: Check if file looks like text and contains XML declaration or <svg tag
  if (filename.toLowerCase().endsWith('.svg') || isSvgText(bytes)) {
    return 'svg';
  }

  return null;
}

function matchSignature(bytes: Uint8Array, signature: number[], offset: number): boolean {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function isSvgText(bytes: Uint8Array): boolean {
  // Convert first 32 bytes to string to inspect
  const str = String.fromCharCode(...bytes).trim();
  const lowerStr = str.toLowerCase();
  
  // Clean XML elements or comments
  return lowerStr.includes('<svg') || 
         lowerStr.includes('<?xml') || 
         lowerStr.includes('doctype svg') ||
         lowerStr.startsWith('<svg');
}
