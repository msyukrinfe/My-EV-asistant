const THAI_STOP_WORDS = new Set([
  'และ', 'หรือ', 'ที่', 'ของ', 'ใน', 'การ', 'ความ', 'ได้', 'มี', 'ไม่', 'ให้', 'จะ',
  'เป็น', 'คือ', 'จาก', 'กับ', 'ด้วย', 'โดย', 'นี้', 'นั้น', 'ซึ่ง', 'แต่', 'ถ้า',
  'เมื่อ', 'หาก', 'อยู่', 'แล้ว', 'ยัง', 'ต้อง', 'ควร', 'สามารถ', 'อาจ', 'ไป', 'มา',
  'ทำ', 'ใช้', 'ระบบ', 'รถ', 'รถยนต์', 'ไฟฟ้า', 'the', 'and', 'for', 'with', 'that',
  'this', 'from', 'are', 'was', 'can', 'not', 'you', 'your', 'how', 'what', 'when',
]);

// EV-specific domain synonyms to boost retrieval recall for Thai beginners
const EV_SYNONYM_MAP: Record<string, string[]> = {
  ชาร์จ: ['charging', 'charge', 'ac', 'dc', 'หัวชาร์จ', 'แบตเตอรี่'],
  แบต: ['แบตเตอรี่', 'battery', 'soc', 'kwh', 'hv'],
  แบตเตอรี่: ['แบต', 'battery', 'soc', 'kwh'],
  ไฟเตือน: ['warning', 'indicator', 'สัญลักษณ์', 'หน้าปัด', 'error', 'แจ้งเตือน'],
  ไฟโชว์: ['ไฟเตือน', 'warning', 'indicator', 'หน้าปัด'],
  หน้าปัด: ['cluster', 'instrument', 'display', 'ไฟเตือน'],
  ลมยาง: ['tpms', 'tire', 'pressure', 'ยาง'],
  เบรก: ['brake', 'abs', 'epb', 'regen'],
  กุญแจ: ['key', 'smart', 'nfc', 'ล็อก'],
  แอร์: ['ac', 'climate', 'hvac', 'ปรับอากาศ'],
  อัปเดต: ['ota', 'update', 'software'],
  ลากจูง: ['tow', 'towing', 'ฉุกเฉิน'],
  รีเซ็ต: ['reset', 'restart', 'reboot'],
  ระยะทาง: ['range', 'wltp', 'nedc', 'km'],
};

let thaiSegmenter: Intl.Segmenter | null = null;
try {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    thaiSegmenter = new Intl.Segmenter('th', { granularity: 'word' });
  }
} catch {
  thaiSegmenter = null;
}

export function tokenizeThaiAndEnglish(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return [];

  const tokens: string[] = [];

  if (thaiSegmenter) {
    for (const seg of thaiSegmenter.segment(normalized)) {
      if (!seg.isWordLike) continue;
      const w = seg.segment.trim();
      if (w.length >= 2 && !THAI_STOP_WORDS.has(w)) {
        tokens.push(w);
      }
    }
  } else {
    for (const part of normalized.split(/\s+/)) {
      if (part.length >= 2 && !THAI_STOP_WORDS.has(part)) {
        tokens.push(part);
      }
    }
  }

  return tokens;
}

export function extractTopKeywords(text: string, maxKeywords = 45): string[] {
  const tokens = tokenizeThaiAndEnglish(text);
  const freq = new Map<string, number>();

  for (const tok of tokens) {
    freq.set(tok, (freq.get(tok) || 0) + 1);
  }

  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word]) => word);
}

export function expandQueryTokens(queryText: string): string[] {
  const baseTokens = tokenizeThaiAndEnglish(queryText);
  const expanded = new Set<string>(baseTokens);

  for (const tok of baseTokens) {
    const syns = EV_SYNONYM_MAP[tok];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }

  return Array.from(expanded);
}
