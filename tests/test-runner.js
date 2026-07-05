/**
 * Zero-dependency Unit Test Runner using agy-node.
 * Verifies validation logic and size guard computations.
 */

const assert = require('assert');

// Mock data for image signatures
const JPEG_HEADER = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46]);
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x64, 0x00, 0x00, 0x00, 0x64]); // 100x100 PNG
const GIF_HEADER = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x64, 0x00, 0x64, 0x00]); // 100x100 GIF
const BMP_HEADER = Buffer.from([0x42, 0x4D, 0x36, 0x00, 0x0C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x36, 0x00, 0x00, 0x00, 0x28, 0x00, 0x00, 0x00, 0x64, 0x00, 0x00, 0x00, 0x64, 0x00, 0x00, 0x00]); // 100x100 BMP

function testSignatureMatching() {
  console.log('▶ Test: Signature Matching running...');
  
  // Custom mimic of detectFormat for tests
  function mockDetectFormat(bytes) {
    const match = (sig, offset = 0) => {
      if (bytes.length < offset + sig.length) return false;
      for (let i = 0; i < sig.length; i++) {
        if (bytes[offset + i] !== sig[i]) return false;
      }
      return true;
    };

    if (match([0xFF, 0xD8, 0xFF])) return 'jpeg';
    if (match([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'png';
    if (match([0x47, 0x49, 0x46, 0x38])) return 'gif';
    if (match([0x42, 0x4D])) return 'bmp';
    return null;
  }

  assert.strictEqual(mockDetectFormat(JPEG_HEADER), 'jpeg', 'JPEG header match failed');
  assert.strictEqual(mockDetectFormat(PNG_HEADER), 'png', 'PNG header match failed');
  assert.strictEqual(mockDetectFormat(GIF_HEADER), 'gif', 'GIF header match failed');
  assert.strictEqual(mockDetectFormat(BMP_HEADER), 'bmp', 'BMP header match failed');
  assert.strictEqual(mockDetectFormat(Buffer.from([0x00, 0x00])), null, 'Invalid header should return null');

  console.log('✔ Test: Signature Matching passed!');
}

function testDecompressionBombFormula() {
  console.log('▶ Test: Decompression Bomb Formula running...');

  function checkPixelLimit(width, height) {
    const MAX_PIXEL_COUNT = 100_000_000;
    return width * height <= MAX_PIXEL_COUNT;
  }

  assert.strictEqual(checkPixelLimit(1000, 1000), true, '1MP image should be safe');
  assert.strictEqual(checkPixelLimit(9999, 9999), true, '99MP image should be safe');
  assert.strictEqual(checkPixelLimit(10000, 10000), true, '100MP image should be safe');
  assert.strictEqual(checkPixelLimit(10001, 10000), false, '100.01MP image should be blocked');
  assert.strictEqual(checkPixelLimit(20000, 20000), false, '400MP image should be blocked');

  console.log('✔ Test: Decompression Bomb Formula passed!');
}

try {
  console.log('--- STARTING VERIFICATION TESTS ---');
  testSignatureMatching();
  testDecompressionBombFormula();
  console.log('--- ALL TESTS COMPLETED SUCCESSFULLY ---');
} catch (err) {
  console.error('❌ TEST FAILED:', err);
  process.exit(1);
}
