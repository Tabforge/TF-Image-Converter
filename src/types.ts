export type SupportedInputFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'bmp' | 'ico' | 'tiff' | 'svg' | 'heic';
export type SupportedOutputFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'bmp' | 'ico';

export interface EncodeOptions {
  quality: number; // 0 to 100
  format: SupportedOutputFormat;
}

export interface IImageConverter {
  readonly supportedInputFormats: ReadonlyArray<SupportedInputFormat>;
  readonly supportedOutputFormats: ReadonlyArray<SupportedOutputFormat>;
  decode(data: ArrayBuffer): Promise<ImageData>;
  encode(imageData: ImageData, options: EncodeOptions): Promise<ArrayBuffer>;
}

export interface ConversionJob {
  id: string;
  inputBuffer: ArrayBuffer;
  inputFormat: SupportedInputFormat;
  outputFormat: SupportedOutputFormat;
  options: EncodeOptions;
}

export interface ConversionResult {
  id: string;
  success: boolean;
  outputBuffer?: ArrayBuffer;
  error?: string;
}

export interface ValidationResult {
  valid: boolean;
  detectedFormat: SupportedInputFormat | null;
  error?: string;
  sizeBytes: number;
}
