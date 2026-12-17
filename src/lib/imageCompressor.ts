const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_COMPRESSED_BYTES = 950_000; // Stay safely under 1 MB limit
const MAX_DIMENSION = 1440;

export interface CompressedImageResult {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
  previewDataUrl: string;
  byteSize: number;
}

export async function validateAndCompressImage(
  file: File
): Promise<CompressedImageResult> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('รองรับเฉพาะไฟล์รูปภาพ JPEG, PNG และ WebP เท่านั้น');
  }

  if (file.size > 25 * 1024 * 1024) {
    throw new Error('ไฟล์รูปภาพมีขนาดใหญ่เกิน 25 MB กรุณาเลือกรูปที่เล็กลง');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพนี้ได้'));
      el.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ');
    }
    ctx.drawImage(img, 0, 0, width, height);

    // Output JPEG or WebP for compact payload size while preserving clarity
    const targetMime: 'image/jpeg' | 'image/webp' =
      file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

    let quality = 0.85;
    let dataUrl = canvas.toDataURL(targetMime, quality);
    let base64 = dataUrl.split(',')[1] || '';
    let approxBytes = Math.floor((base64.length * 3) / 4);

    while (approxBytes > MAX_COMPRESSED_BYTES && quality > 0.35) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL(targetMime, quality);
      base64 = dataUrl.split(',')[1] || '';
      approxBytes = Math.floor((base64.length * 3) / 4);
    }

    // If still too large, downscale dimensions further
    if (approxBytes > MAX_COMPRESSED_BYTES) {
      canvas.width = Math.max(1, Math.round(width * 0.7));
      canvas.height = Math.max(1, Math.round(height * 0.7));
      const ctx2 = canvas.getContext('2d');
      if (ctx2) {
        ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL(targetMime, 0.75);
        base64 = dataUrl.split(',')[1] || '';
        approxBytes = Math.floor((base64.length * 3) / 4);
      }
    }

    if (approxBytes > MAX_COMPRESSED_BYTES) {
      throw new Error('ไม่สามารถบีบอัดรูปภาพให้ต่ำกว่า 1 MB ได้ กรุณาเลือกรูปอื่น');
    }

    // Release canvas bitmap memory
    canvas.width = 0;
    canvas.height = 0;

    return {
      mimeType: targetMime,
      base64Data: base64,
      previewDataUrl: dataUrl,
      byteSize: approxBytes,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
