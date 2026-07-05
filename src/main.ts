import { validateFile } from './validation/file-validator';
import { checkDecompressionBomb } from './validation/size-guard';
import { workerManager } from './workers/worker-manager';
import { FORMAT_LABELS } from './constants';
import { SupportedInputFormat, SupportedOutputFormat } from './types';

// Service Worker Registration for PWA / Offline usage
if ('serviceWorker' in navigator && !import.meta.env.DEV) {
  // Dynamic import of virtual module to satisfy bundler
  import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({ immediate: true });
  }).catch(err => {
    console.warn('PWA Service Worker register edilemedi:', err);
  });
}

// State Management
let selectedFile: File | null = null;
let detectedInputFormat: SupportedInputFormat | null = null;
let activeDownloadUrl: string | null = null;

// UI Elements
const uploadZone = document.getElementById('upload-zone') as HTMLDivElement;
const fileInput = document.getElementById('file-input') as HTMLInputElement;
const filePanel = document.getElementById('file-panel') as HTMLElement;
const fileNameEl = document.getElementById('file-name') as HTMLSpanElement;
const fileSizeEl = document.getElementById('file-size') as HTMLSpanElement;
const fileTypeBadgeEl = document.getElementById('file-type-badge') as HTMLSpanElement;
const btnRemove = document.getElementById('btn-remove') as HTMLButtonElement;

const formatSelect = document.getElementById('format-select') as HTMLSelectElement;
const qualityGroup = document.getElementById('quality-group') as HTMLDivElement;
const qualitySlider = document.getElementById('quality-slider') as HTMLInputElement;
const qualityVal = document.getElementById('quality-val') as HTMLSpanElement;
const qualityDesc = document.getElementById('quality-desc') as HTMLSpanElement;

const btnConvert = document.getElementById('btn-convert') as HTMLButtonElement;
const progressPanel = document.getElementById('progress-panel') as HTMLElement;
const progressText = document.getElementById('progress-text') as HTMLParagraphElement;
const progressBar = document.getElementById('progress-bar') as HTMLDivElement;

const successPanel = document.getElementById('success-panel') as HTMLElement;
const successMeta = document.getElementById('success-meta') as HTMLParagraphElement;
const btnDownload = document.getElementById('btn-download') as HTMLAnchorElement;

const errorPanel = document.getElementById('error-panel') as HTMLElement;
const errorMessage = document.getElementById('error-message') as HTMLParagraphElement;

// Initialization
setupEventListeners();
updateFormatOptions();

function setupEventListeners() {
  // Drag & Drop
  uploadZone.addEventListener('click', () => fileInput.click());
  
  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('dragover');
  });

  uploadZone.addEventListener('dragleave', () => {
    uploadZone.classList.remove('dragover');
  });

  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      handleFileSelected(fileInput.files[0]);
    }
  });

  // Remove selected file
  btnRemove.addEventListener('click', resetState);

  // Format selection changes layout
  formatSelect.addEventListener('change', () => {
    updateQualityControlsLayout();
  });

  // Quality Slider updates display
  qualitySlider.addEventListener('input', () => {
    const val = qualitySlider.value;
    const format = formatSelect.value as SupportedOutputFormat;
    
    if (format === 'png') {
      // Map slider value (0-100) to OxiPNG optimization levels (1-6)
      const level = mapQualityToOxiPngLevel(parseInt(val, 10));
      qualityVal.textContent = `Seviye ${level} (Yavaş/Daha Küçük)`;
    } else {
      qualityVal.textContent = `${val}%`;
    }
  });

  // Convert Action trigger
  btnConvert.addEventListener('click', handleConversion);
}

/**
 * Handles validation and file selection updates.
 */
async function handleFileSelected(file: File) {
  resetState();
  hideError();

  try {
    // 1. Validate file (Size limits + Magic numbers check)
    const valResult = await validateFile(file);
    if (!valResult.valid || !valResult.detectedFormat) {
      showError('Geçersiz Görsel', valResult.error || 'Dosya doğrulaması başarısız oldu.');
      return;
    }

    // 2. Check for decompression bombs (100MP limit check via headers)
    const bombResult = await checkDecompressionBomb(file, valResult.detectedFormat);
    if (!bombResult.safe) {
      showError('Güvenlik Reddi (Decompression Bomb)', bombResult.error || 'Çok büyük piksel boyutu tespit edildi.');
      return;
    }

    selectedFile = file;
    detectedInputFormat = valResult.detectedFormat;

    // UI State updates
    fileNameEl.textContent = file.name;
    fileSizeEl.textContent = formatBytes(file.size);
    fileTypeBadgeEl.textContent = FORMAT_LABELS[detectedInputFormat].toUpperCase();
    
    uploadZone.style.display = 'none';
    filePanel.style.display = 'block';

    updateFormatOptions();
    updateQualityControlsLayout();
  } catch (err: any) {
    showError('Dosya İşleme Hatası', err.message || 'Dosya yüklenirken bir hata oluştu.');
  }
}

/**
 * Filters output options based on the input format.
 */
function updateFormatOptions() {
  if (!detectedInputFormat) return;

  const currentSelection = formatSelect.value;
  
  // Clean options first
  formatSelect.innerHTML = '';

  const outputFormats: { value: SupportedOutputFormat; label: string }[] = [
    { value: 'jpeg', label: 'JPEG (MozJPEG Enkoder)' },
    { value: 'png', label: 'PNG (OxiPNG Optimizasyonlu)' },
    { value: 'webp', label: 'WebP (Dengeli Sıkıştırma)' },
    { value: 'avif', label: 'AVIF (Yüksek Kalite Sıkıştırma)' },
    { value: 'bmp', label: 'BMP (Kayıpsız / Ham)' },
    { value: 'ico', label: 'ICO (Favicon Paketi - 16, 32, 48, 64px)' }
  ];

  // Populate. (e.g. we don't want to show SVG or HEIC as output since they are input-only)
  outputFormats.forEach(fmt => {
    // Do not show output format identical to input format to avoid redundant conversions
    if (fmt.value === detectedInputFormat) return;
    
    const opt = document.createElement('option');
    opt.value = fmt.value;
    opt.textContent = fmt.label;
    formatSelect.appendChild(opt);
  });

  // Try to preserve previous selection if it is still available
  const hasSelected = Array.from(formatSelect.options).some(opt => opt.value === currentSelection);
  if (hasSelected) {
    formatSelect.value = currentSelection;
  }
}

/**
 * Adjusts quality slider ranges and descriptions based on target output format.
 */
function updateQualityControlsLayout() {
  const targetFormat = formatSelect.value as SupportedOutputFormat;

  if (targetFormat === 'bmp' || targetFormat === 'ico') {
    // Quality parameters are not applicable for BMP (raw) and ICO (bundles raw PNGs)
    qualityGroup.style.display = 'none';
  } else {
    qualityGroup.style.display = 'block';
    
    if (targetFormat === 'png') {
      qualitySlider.min = '1';
      qualitySlider.max = '6';
      qualitySlider.value = '4';
      qualityVal.textContent = 'Seviye 4 (Yavaş/Daha Küçük)';
      qualityDesc.innerHTML = `
        * OxiPNG Optimizasyonu: Kayıpsız sıkıştırma algoritması çalıştırır. 
        Orijinal görsel verisinden sıfır kayıpla dosya boyutunu en aza indirir.
      `;
    } else {
      qualitySlider.min = '5';
      qualitySlider.max = '100';
      qualitySlider.value = '85';
      qualityVal.textContent = '85%';
      qualityDesc.innerHTML = `
        * Kalite ayarı: Gereksiz ek kalite kaybı yaratmadan, 
        kullanıcı kontrollü kalite seviyesiyle en yüksek sadakatte dönüşüm hedefler.
      `;
    }
  }
}

/**
 * Manages the conversion pipeline.
 */
async function handleConversion() {
  if (!selectedFile || !detectedInputFormat) return;

  const targetFormat = formatSelect.value as SupportedOutputFormat;
  const quality = parseInt(qualitySlider.value, 10);

  // Show progress state
  setUiState('converting');
  updateProgress(20, 'Görsel dosyası okunuyor...');

  try {
    const arrayBuffer = await selectedFile.arrayBuffer();
    updateProgress(45, 'WebAssembly Codec modülleri yükleniyor...');

    // Convert options mapping
    const options = {
      quality,
      format: targetFormat
    };

    updateProgress(70, 'Dönüşüm ve optimizasyon işlemi sürdürülüyor...');
    
    // Execute conversion in Worker threads via manager
    const outputBuffer = await workerManager.convertImage(
      arrayBuffer,
      detectedInputFormat,
      targetFormat,
      options
    );

    updateProgress(100, 'Tamamlandı!');

    // Success State
    const outputBlob = new Blob([outputBuffer], { type: getMimeTypeForOutput(targetFormat) });
    
    // Release previous URL to free up browser memory
    if (activeDownloadUrl) {
      URL.revokeObjectURL(activeDownloadUrl);
    }
    activeDownloadUrl = URL.createObjectURL(outputBlob);

    // Update Download Link
    btnDownload.href = activeDownloadUrl;
    
    // Set descriptive file name
    const originalNameWithoutExt = selectedFile.name.substring(0, selectedFile.name.lastIndexOf('.'));
    btnDownload.download = `${originalNameWithoutExt}_converted.${targetFormat}`;

    successMeta.textContent = `Yeni Dosya Boyutu: ${formatBytes(outputBlob.size)} (Değişim: ${calculateSizeDiff(selectedFile.size, outputBlob.size)})`;
    
    setUiState('success');
  } catch (err: any) {
    setUiState('error');
    showError('Dönüştürme Başarısız', err.message || 'Beklenmeyen bir worker hatası oluştu.');
  }
}

// Helpers
function mapQualityToOxiPngLevel(quality: number): number {
  // Quality is 1-6 range directly set for PNG
  return Math.min(6, Math.max(1, quality));
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function calculateSizeDiff(oldSize: number, newSize: number): string {
  const diff = newSize - oldSize;
  const pct = ((diff / oldSize) * 100).toFixed(1);
  if (diff < 0) {
    return `%${Math.abs(parseFloat(pct))} daha küçük`;
  }
  return `%${pct} daha büyük`;
}

function getMimeTypeForOutput(format: SupportedOutputFormat): string {
  const mimeMap: Record<SupportedOutputFormat, string> = {
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif',
    bmp: 'image/bmp',
    ico: 'image/x-icon'
  };
  return mimeMap[format];
}

function setUiState(state: 'idle' | 'converting' | 'success' | 'error') {
  if (state === 'idle') {
    filePanel.style.display = 'block';
    progressPanel.style.display = 'none';
    successPanel.style.display = 'none';
    btnConvert.disabled = false;
  } else if (state === 'converting') {
    filePanel.style.display = 'none';
    progressPanel.style.display = 'block';
    successPanel.style.display = 'none';
    hideError();
  } else if (state === 'success') {
    filePanel.style.display = 'none';
    progressPanel.style.display = 'none';
    successPanel.style.display = 'block';
  } else if (state === 'error') {
    filePanel.style.display = 'block';
    progressPanel.style.display = 'none';
    successPanel.style.display = 'none';
  }
}

function updateProgress(percent: number, text: string) {
  progressBar.style.width = `${percent}%`;
  progressText.textContent = text;
}

function showError(title: string, message: string) {
  errorPanel.style.display = 'block';
  const errorTitle = document.getElementById('error-title') as HTMLSpanElement;
  errorTitle.textContent = title;
  errorMessage.textContent = message;
  
  // Scroll to error
  errorPanel.scrollIntoView({ behavior: 'smooth' });
}

function hideError() {
  errorPanel.style.display = 'none';
}

function resetState() {
  selectedFile = null;
  detectedInputFormat = null;
  
  if (activeDownloadUrl) {
    URL.revokeObjectURL(activeDownloadUrl);
    activeDownloadUrl = null;
  }

  fileInput.value = '';
  uploadZone.style.display = 'block';
  filePanel.style.display = 'none';
  progressPanel.style.display = 'none';
  successPanel.style.display = 'none';
  hideError();
}
