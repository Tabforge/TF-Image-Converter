import { ConversionJob, ConversionResult, SupportedInputFormat, SupportedOutputFormat } from '../types';
import { decodeNatively, encodeBmp } from '../utils/image-data-utils';

// jSquash imports (ESM)
// Note: We import the modules dynamically in the code to keep initial load fast and conditional.
// WASM URL imports via Vite ?url suffix
import jpegDecWasmUrl from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?url';
import jpegEncWasmUrl from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import pngWasmUrl from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url';
import webpDecWasmUrl from '@jsquash/webp/codec/dec/webp_dec.wasm?url';
import webpEncWasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import avifDecWasmUrl from '@jsquash/avif/codec/dec/avif_dec.wasm?url';
import avifEncWasmUrl from '@jsquash/avif/codec/enc/avif_enc.wasm?url';
import oxipngWasmUrl from '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url';
import resvgWasmUrl from '@resvg/resvg-wasm/index_bg.wasm?url';

// Cache compiled WASM modules to avoid recompiling on every job
const wasmCache = new Map<string, WebAssembly.Module>();

async function getWasmModule(url: string): Promise<WebAssembly.Module> {
  if (wasmCache.has(url)) {
    return wasmCache.get(url)!;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`WASM binary fetch hatası: ${response.statusText} (${url})`);
  }
  const module = await WebAssembly.compileStreaming(response);
  wasmCache.set(url, module);
  return module;
}

// Lazy initialization variables for codecs
let jpegDecInitDone = false;
let jpegEncInitDone = false;
let pngInitDone = false;
let webpDecInitDone = false;
let webpEncInitDone = false;
let avifDecInitDone = false;
let avifEncInitDone = false;
let oxipngInitDone = false;
let resvgInitDone = false;

// Custom dynamic imports for libraries to run inside the Web Worker
let jpegCodec: any = null;
let pngCodec: any = null;
let webpCodec: any = null;
let avifCodec: any = null;
let oxipngCodec: any = null;
let resvgCodec: any = null;
let libheifModule: any = null;
let tiffModule: any = null;
let gifModule: any = null;
let icojsModule: any = null;

// Worker self reference
const ctx: Worker = self as any;

ctx.addEventListener('message', async (e: MessageEvent<ConversionJob>) => {
  const job = e.data;
  try {
    // 1. Decode step: Convert input buffer to ImageData
    const imageData = await decodeImage(job.inputBuffer, job.inputFormat);

    // Decompression bomb check post-decode (just in case)
    const pixels = imageData.width * imageData.height;
    const MAX_PIXEL_COUNT = 100_000_000;
    if (pixels > MAX_PIXEL_COUNT) {
      throw new Error(`Decompression bomb koruması: Görsel çözünürlüğü (${imageData.width}x${imageData.height}) 100 Megapiksel limitini aşıyor.`);
    }

    // 2. Encode step: Convert ImageData to target format ArrayBuffer
    const outputBuffer = await encodeImage(imageData, job.outputFormat, job.options);

    // 3. Send success response back with transferable ArrayBuffer for zero-copy performance
    ctx.postMessage({
      id: job.id,
      success: true,
      outputBuffer
    } as ConversionResult, [outputBuffer]);
  } catch (err: any) {
    console.error(`Worker Dönüşüm Hatası [Job: ${job.id}]:`, err);
    ctx.postMessage({
      id: job.id,
      success: false,
      error: err.message || 'Bilinmeyen bir hata oluştu.'
    } as ConversionResult);
  }
});

/**
 * Decodes various image formats into raw ImageData.
 */
async function decodeImage(buffer: ArrayBuffer, format: SupportedInputFormat): Promise<ImageData> {
  // Try native decoding first for natively supported web formats (fastest & memory safe)
  if (['jpeg', 'png', 'webp', 'bmp', 'gif'].includes(format)) {
    try {
      const mimeTypes: Record<string, string> = {
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        bmp: 'image/bmp',
        gif: 'image/gif'
      };
      return await decodeNatively(buffer, mimeTypes[format]);
    } catch (nativeErr) {
      console.warn(`Native decode başarısız oldu (${format}), WASM fallback denenecek:`, nativeErr);
    }
  }

  // WASM fallback or custom decoder
  switch (format) {
    case 'jpeg': {
      if (!jpegCodec) {
        jpegCodec = await import('@jsquash/jpeg');
      }
      if (!jpegDecInitDone) {
        const wasmModule = await getWasmModule(jpegDecWasmUrl);
        await jpegCodec.init(wasmModule);
        jpegDecInitDone = true;
      }
      return await jpegCodec.decode(buffer);
    }
    
    case 'png': {
      if (!pngCodec) {
        pngCodec = await import('@jsquash/png');
      }
      if (!pngInitDone) {
        const wasmModule = await getWasmModule(pngWasmUrl);
        await pngCodec.init(wasmModule);
        pngInitDone = true;
      }
      return await pngCodec.decode(buffer);
    }

    case 'webp': {
      if (!webpCodec) {
        webpCodec = await import('@jsquash/webp');
      }
      if (!webpDecInitDone) {
        const wasmModule = await getWasmModule(webpDecWasmUrl);
        await webpCodec.init(wasmModule);
        webpDecInitDone = true;
      }
      return await webpCodec.decode(buffer);
    }

    case 'avif': {
      if (!avifCodec) {
        avifCodec = await import('@jsquash/avif');
      }
      if (!avifDecInitDone) {
        const wasmModule = await getWasmModule(avifDecWasmUrl);
        await avifCodec.init(wasmModule);
        avifDecInitDone = true;
      }
      return await avifCodec.decode(buffer);
    }

    case 'gif': {
      // Decode GIF frames using gifuct-js to extract the first frame
      if (!gifModule) {
        gifModule = await import('gifuct-js');
      }
      const gif = gifModule.parseGIF(buffer);
      const frames = gifModule.decompressFrames(gif, true);
      if (frames.length === 0) {
        throw new Error('GIF dosyasında hiçbir kare bulunamadı.');
      }
      
      const firstFrame = frames[0];
      const width = gif.lsd.width;
      const height = gif.lsd.height;
      
      // gifuct-js returns RGBA patch array. We format it into standard ImageData.
      // If it's a sub-frame patch, draw it on a full logical canvas.
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d')!;
      const frameImageData = ctx.createImageData(firstFrame.dims.width, firstFrame.dims.height);
      frameImageData.data.set(firstFrame.patch);
      
      ctx.putImageData(frameImageData, firstFrame.dims.left, firstFrame.dims.top);
      return ctx.getImageData(0, 0, width, height);
    }

    case 'ico': {
      if (!icojsModule) {
        const icoModuleImport = await import('icojs');
        // Handle default import differences
        icojsModule = icoModuleImport.default || icoModuleImport;
      }
      const parsedImages = await icojsModule.parse(buffer, 'image/png');
      if (parsedImages.length === 0) {
        throw new Error('ICO dosyasında görsel bulunamadı.');
      }
      // Sort images by width (descending) to get the highest resolution icon
      parsedImages.sort((a: any, b: any) => b.width - a.width);
      const largestIcon = parsedImages[0];
      
      // Decode the PNG buffer of the largest icon natively
      return await decodeNatively(largestIcon.buffer, 'image/png');
    }

    case 'tiff': {
      if (!tiffModule) {
        tiffModule = await import('tiff');
      }
      const ifds = tiffModule.decode(buffer);
      if (ifds.length === 0) {
        throw new Error('TIFF dosyasında sayfa bulunamadı.');
      }
      const page = ifds[0];
      const width = page.width;
      const height = page.height;
      
      // Allocate ImageData buffer
      const rgbaData = new Uint8ClampedArray(width * height * 4);
      const rawData = page.data;
      const components = page.components || 4; // Gray=1, RGB=3, RGBA=4
      const bits = page.bitsPerSample || 8;
      
      // Helper to map pixel value to 0-255
      const getVal = (idx: number) => {
        let val = rawData[idx];
        if (bits === 16) val = Math.floor(val / 256);
        else if (bits === 32) val = Math.floor(val * 255); // float representation
        return Math.max(0, Math.min(255, val));
      };

      let rawIndex = 0;
      let rgbaIndex = 0;
      const pixelCount = width * height;

      for (let i = 0; i < pixelCount; i++) {
        if (components === 4) {
          rgbaData[rgbaIndex] = getVal(rawIndex);     // R
          rgbaData[rgbaIndex + 1] = getVal(rawIndex + 1); // G
          rgbaData[rgbaIndex + 2] = getVal(rawIndex + 2); // B
          rgbaData[rgbaIndex + 3] = getVal(rawIndex + 3); // A
          rawIndex += 4;
        } else if (components === 3) {
          rgbaData[rgbaIndex] = getVal(rawIndex);     // R
          rgbaData[rgbaIndex + 1] = getVal(rawIndex + 1); // G
          rgbaData[rgbaIndex + 2] = getVal(rawIndex + 2); // B
          rgbaData[rgbaIndex + 3] = 255;              // A
          rawIndex += 3;
        } else if (components === 1) {
          const gray = getVal(rawIndex);
          rgbaData[rgbaIndex] = gray;                 // R
          rgbaData[rgbaIndex + 1] = gray;             // G
          rgbaData[rgbaIndex + 2] = gray;             // B
          rgbaData[rgbaIndex + 3] = 255;              // A
          rawIndex += 1;
        } else {
          throw new Error(`Desteklenmeyen TIFF component sayısı: ${components}`);
        }
        rgbaIndex += 4;
      }

      return new ImageData(rgbaData, width, height);
    }

    case 'svg': {
      if (!resvgCodec) {
        resvgCodec = await import('@resvg/resvg-wasm');
      }
      if (!resvgInitDone) {
        const wasmModule = await getWasmModule(resvgWasmUrl);
        await resvgCodec.initWasm(wasmModule);
        resvgInitDone = true;
      }
      
      const svgText = new TextDecoder('utf-8').decode(buffer);
      const resvg = new resvgCodec.Resvg(svgText, {
        fitTo: {
          mode: 'original' // We rasterize at original scale
        }
      });
      
      const pngRender = resvg.render();
      const pngBuffer = pngRender.asPng();
      
      // Now decode this rendered PNG natively to get ImageData
      return await decodeNatively(pngBuffer.buffer, 'image/png');
    }

    case 'heic': {
      if (!libheifModule) {
        const libheifImport = await import('libheif-js/libheif-wasm/libheif-bundle.mjs');
        libheifModule = libheifImport.default || libheifImport;
      }
      
      const decoder = new libheifModule.HeifDecoder();
      const images = decoder.decode(buffer);
      if (images.length === 0) {
        throw new Error('HEIC dosyasında görsel bulunamadı.');
      }
      const image = images[0];
      const width = image.get_width();
      const height = image.get_height();
      
      const canvas = new OffscreenCanvas(width, height);
      const canvasCtx = canvas.getContext('2d')!;
      const imageData = canvasCtx.createImageData(width, height);
      
      await new Promise<void>((resolve, reject) => {
        image.display(imageData, (displayImageData: ImageData | null) => {
          if (!displayImageData) {
            reject(new Error('HEIC görseli çözümlenemedi.'));
          } else {
            resolve();
          }
        });
      });
      
      return imageData;
    }

    default:
      throw new Error(`Çözümleme için desteklenmeyen format: ${format}`);
  }
}

/**
 * Encodes ImageData into target format ArrayBuffer.
 */
async function encodeImage(imageData: ImageData, format: SupportedOutputFormat, options: any): Promise<ArrayBuffer> {
  const quality = options.quality;

  switch (format) {
    case 'jpeg': {
      if (!jpegCodec) {
        jpegCodec = await import('@jsquash/jpeg');
      }
      if (!jpegEncInitDone) {
        const wasmModule = await getWasmModule(jpegEncWasmUrl);
        await jpegCodec.init(wasmModule);
        jpegEncInitDone = true;
      }
      // Encode with MozJPEG
      return await jpegCodec.encode(imageData, { quality });
    }

    case 'png': {
      if (!pngCodec) {
        pngCodec = await import('@jsquash/png');
      }
      if (!pngInitDone) {
        const wasmModule = await getWasmModule(pngWasmUrl);
        await pngCodec.init(wasmModule);
        pngInitDone = true;
      }
      
      const pngBuffer = await pngCodec.encode(imageData);
      
      // Perform lossless optimization with OxiPNG for maximum compression and zero server weight
      // OxiPNG will compress the PNG buffer directly
      try {
        if (!oxipngCodec) {
          oxipngCodec = await import('@jsquash/oxipng');
        }
        if (!oxipngInitDone) {
          const wasmModule = await getWasmModule(oxipngWasmUrl);
          await oxipngCodec.init(wasmModule);
          oxipngInitDone = true;
        }
        
        // Quality factor 0-100 maps to OxiPNG optimization levels 0-6
        // Default level 2 (quality 40-70) or level 4 (quality 80-100)
        let level = 2;
        if (quality > 85) level = 4;
        else if (quality < 30) level = 1;
        
        const optimized = await oxipngCodec.optimise(pngBuffer, { level, interlace: false });
        return optimized;
      } catch (oxiErr) {
        console.warn('OxiPNG optimizasyonu başarısız oldu, optimize edilmemiş PNG döndürülüyor:', oxiErr);
        return pngBuffer;
      }
    }

    case 'webp': {
      if (!webpCodec) {
        webpCodec = await import('@jsquash/webp');
      }
      if (!webpEncInitDone) {
        const wasmModule = await getWasmModule(webpEncWasmUrl);
        await webpCodec.init(wasmModule);
        webpEncInitDone = true;
      }
      // Default to lossy compilation with option quality
      return await webpCodec.encode(imageData, { quality });
    }

    case 'avif': {
      if (!avifCodec) {
        avifCodec = await import('@jsquash/avif');
      }
      if (!avifEncInitDone) {
        const wasmModule = await getWasmModule(avifEncWasmUrl);
        await avifCodec.init(wasmModule);
        avifEncInitDone = true;
      }
      // Speed 6 is balanced for browser encoding (range 1-10)
      return await avifCodec.encode(imageData, { quality, speed: 6 });
    }

    case 'bmp': {
      // Uncompressed 24-bit BMP encode (fast and robust)
      return encodeBmp(imageData);
    }

    case 'ico': {
      // Create multi-resolution ICO file using icojs
      if (!icojsModule) {
        const icoModuleImport = await import('icojs');
        icojsModule = icoModuleImport.default || icoModuleImport;
      }
      
      // Standard sizes for favicon ICO container
      const sizes = [16, 32, 48, 64];
      const imagesToPack = [];
      
      for (const size of sizes) {
        // Skip sizes larger than original image size to avoid upscaling blur
        if (size > imageData.width && size > imageData.height) {
          continue;
        }
        
        // Resize original ImageData to target size
        const resizedCanvas = new OffscreenCanvas(size, size);
        const resizedCtx = resizedCanvas.getContext('2d')!;
        
        // Native browser resize is high quality (uses bilinear/bicubic filter)
        const originalBitmap = await createImageBitmap(imageData);
        resizedCtx.drawImage(originalBitmap, 0, 0, imageData.width, imageData.height, 0, 0, size, size);
        originalBitmap.close();
        
        const sizeBlob = await resizedCanvas.convertToBlob({ type: 'image/png' });
        const sizeBuffer = await sizeBlob.arrayBuffer();
        
        imagesToPack.push({
          buffer: sizeBuffer,
          width: size,
          height: size
        });
      }
      
      // Fallback: If no sizes were added (e.g. image is extremely small like 8x8), pack it directly
      if (imagesToPack.length === 0) {
        const size = 16;
        const resizedCanvas = new OffscreenCanvas(size, size);
        const resizedCtx = resizedCanvas.getContext('2d')!;
        const originalBitmap = await createImageBitmap(imageData);
        resizedCtx.drawImage(originalBitmap, 0, 0, size, size);
        originalBitmap.close();
        const sizeBlob = await resizedCanvas.convertToBlob({ type: 'image/png' });
        const sizeBuffer = await sizeBlob.arrayBuffer();
        imagesToPack.push({ buffer: sizeBuffer, width: size, height: size });
      }

      return await icojsModule.encode(imagesToPack);
    }

    default:
      throw new Error(`Dönüştürme için desteklenmeyen format: ${format}`);
  }
}
