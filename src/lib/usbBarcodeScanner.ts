import { soundEffects } from './sound';
import { Product } from '../types';

export interface UsbScannerSettings {
  enabled: boolean;
  enableSound: boolean;
  azertyAutoFix: boolean;
  autoAddToCart: boolean;
  maxIntervalMs: number;
  minBarcodeLength: number;
  autoSubmitOnTimeout: boolean;
  suffixTimeoutMs: number;
}

export interface RawKeyStrokeEvent {
  key: string;
  code: string;
  intervalMs: number;
  timestamp: number;
  currentBuffer: string;
}

export interface LastScanInfo {
  raw: string;
  decoded: string;
  charCount: number;
  durationMs: number;
  avgIntervalMs: number;
  timestamp: number;
  isKeyboardWedge: boolean;
  terminator: 'enter' | 'tab' | 'timeout' | 'manual';
  azertyFixed: boolean;
  alternatives: string[];
}

const STORAGE_KEY = 'bizpilot_usb_scanner_settings';

const DEFAULT_SETTINGS: UsbScannerSettings = {
  enabled: true,
  enableSound: true,
  azertyAutoFix: true,
  autoAddToCart: true,
  maxIntervalMs: 180, // Generous 180ms threshold (supports USB hubs, Bluetooth, 2.4G dongles, Netum, Tera)
  minBarcodeLength: 3,
  autoSubmitOnTimeout: true, // Automatically commit scan if scanner has NO Enter suffix
  suffixTimeoutMs: 280, // 280ms pause after a burst of keys = scan complete
};

// Map French AZERTY top row characters to digits 0-9 (including caps and Belgian/Swiss variants)
const AZERTY_TO_DIGIT: Record<string, string> = {
  '&': '1',
  '1': '1',
  'é': '2',
  'É': '2',
  '2': '2',
  '"': '3',
  '3': '3',
  "'": '4',
  '4': '4',
  '(': '5',
  '5': '5',
  '-': '6',
  '§': '6',
  '|': '6',
  '6': '6',
  'è': '7',
  'È': '7',
  '7': '7',
  '_': '8',
  '!': '8',
  '8': '8',
  'ç': '9',
  'Ç': '9',
  '9': '9',
  'à': '0',
  'À': '0',
  '0': '0',
};

// Swaps for QWERTY vs AZERTY letter transpositions (crucial for model codes like W572 <-> Z572)
const AZERTY_QWERTY_SWAPS: Record<string, string> = {
  'a': 'q', 'A': 'Q',
  'q': 'a', 'Q': 'A',
  'z': 'w', 'Z': 'W',
  'w': 'z', 'W': 'Z',
  'm': ',', 'M': '?',
};

/**
 * Strips AIM Symbology Identifiers (e.g. ]e0 for EAN, ]C1 for Code 128, ]A0 for Code 39, ]Q1 for QR, ]d1 for DataMatrix)
 * and non-printable ASCII control characters (\x00-\x1F, \x7F).
 */
export function stripAimAndControlChars(str: string): string {
  if (!str) return '';
  // Strip non-printable ASCII control chars
  let cleaned = str.replace(/[\x00-\x1F\x7F]/g, '');
  // Strip standard 3-char AIM Symbology Identifier if present (']' + 1 letter + 1 modifier digit/char, e.g. ]E0, ]C1, ]Q1)
  // Previously {1,3} was greedy and ate the first digit of the barcode (e.g. ]E0618... -> 18...)
  cleaned = cleaned.replace(/^\][a-zA-Z][0-9]/, '');
  return cleaned.trim();
}

/**
 * Transposes alphanumeric letters between AZERTY and QWERTY (e.g. Z572 <-> W572)
 */
export function transposeAzertyQwertyLetters(str: string): string {
  if (!str) return '';
  let result = '';
  for (const ch of str) {
    result += AZERTY_QWERTY_SWAPS[ch] || ch;
  }
  return result;
}

/**
 * Normalizes barcode string handling AZERTY keyboard conversion if needed.
 * For instance, if an EAN-13 was scanned on an AZERTY keyboard without shift,
 * '&é"\'(-è_çà' becomes '1234567890'.
 */
export function normalizeBarcode(rawText: string, azertyFix = true, convertHyphenTo6 = true): string {
  if (!rawText) return '';
  const trimmed = stripAimAndControlChars(rawText);

  if (!azertyFix) {
    return trimmed;
  }

  const map = convertHyphenTo6 ? AZERTY_TO_DIGIT : { ...AZERTY_TO_DIGIT, '-': '-' };
  let azertyConverted = '';
  let hasAzertyChar = false;

  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed[i];
    if (map[char] !== undefined) {
      azertyConverted += map[char];
      if (char !== map[char]) {
        hasAzertyChar = true;
      }
    } else {
      azertyConverted += char;
    }
  }

  // If converting produced digits or resolved AZERTY symbols
  if (hasAzertyChar) {
    return azertyConverted;
  }

  return trimmed;
}

/**
 * Generates an array of all possible barcode interpretations
 * (raw, stripped AIM, azerty-converted, code-based, letter-transposed, sanitized, zero-padded)
 */
export function generateBarcodeAlternatives(raw: string, codeBased = ''): string[] {
  const alts = new Set<string>();
  if (!raw && !codeBased) return [];

  const cleanRaw = (raw || '').trim();
  const strippedRaw = stripAimAndControlChars(cleanRaw);

  const baseCandidates = [cleanRaw, strippedRaw, (codeBased || '').trim()].filter(Boolean);

  baseCandidates.forEach((cand) => {
    alts.add(cand);
    alts.add(cand.toLowerCase());
    alts.add(cand.toUpperCase());
    alts.add(cand.replace(/[-\s._/:]/g, ''));

    // AZERTY digit conversion (both with hyphen as 6 and with hyphen preserved)
    const azertyNum = normalizeBarcode(cand, true, true);
    if (azertyNum && azertyNum !== cand) {
      alts.add(azertyNum);
      alts.add(azertyNum.toLowerCase());
      alts.add(azertyNum.toUpperCase());
      alts.add(azertyNum.replace(/[-\s._/:]/g, ''));
    }

    const azertyAlpha = normalizeBarcode(cand, true, false);
    if (azertyAlpha && azertyAlpha !== cand) {
      alts.add(azertyAlpha);
      alts.add(azertyAlpha.toLowerCase());
      alts.add(azertyAlpha.toUpperCase());
      alts.add(azertyAlpha.replace(/[-\s._/:]/g, ''));
    }

    // Letter transposition (e.g. W572 <-> Z572)
    const transposed = transposeAzertyQwertyLetters(cand);
    if (transposed && transposed !== cand) {
      alts.add(transposed);
      alts.add(transposed.toLowerCase());
      alts.add(transposed.toUpperCase());
      alts.add(transposed.replace(/[-\s._/:]/g, ''));

      const transposedAzerty = normalizeBarcode(transposed, true, false);
      if (transposedAzerty && transposedAzerty !== transposed) {
        alts.add(transposedAzerty);
        alts.add(transposedAzerty.toLowerCase());
        alts.add(transposedAzerty.toUpperCase());
        alts.add(transposedAzerty.replace(/[-\s._/:]/g, ''));
      }
    }
  });

  // Zero-padding & Zero-stripping on ALL candidates
  Array.from(alts).forEach((val) => {
    // 1. Version without leading zeros
    const unpadded = val.replace(/^0+/, '');
    if (unpadded && unpadded !== val) {
      alts.add(unpadded);
      alts.add(unpadded.toLowerCase());
      alts.add(unpadded.toUpperCase());
    }

    // 2. Pure digits variations (EAN-13, UPC-A, GTIN-14, EAN-8)
    if (/^\d+$/.test(val)) {
      // 11 digits -> add 0 (UPC-A) and 00 (EAN-13)
      if (val.length === 11) {
        alts.add('0' + val);
        alts.add('00' + val);
      }
      // 12 digits -> add 0 (EAN-13) and 00 (GTIN-14)
      else if (val.length === 12) {
        alts.add('0' + val);
        alts.add('00' + val);
      }
      // 13 digits starting with 0 -> strip leading 0 (UPC-A)
      else if (val.length === 13) {
        if (val.startsWith('0')) alts.add(val.substring(1));
        alts.add('0' + val); // GTIN-14
        // Check digit tolerance: first 12 digits
        alts.add(val.slice(0, 12));
      }
      // 14 digits starting with 0 or 00
      else if (val.length === 14) {
        if (val.startsWith('00')) alts.add(val.substring(2));
        if (val.startsWith('0')) alts.add(val.substring(1));
      }
      // 8 digits EAN-8
      else if (val.length === 8) {
        alts.add(val.slice(0, 7)); // without checksum
        alts.add('00000' + val);
      }
    }
  });

  return Array.from(alts).filter(Boolean);
}

/**
 * Universal, ultra-resilient barcode matching function for products.
 * Handles:
 * - UPC-A vs EAN-13 vs GTIN-14 leading zeros (0 vs no 0 vs 00)
 * - French AZERTY top-row conversion on digits, hyphens, and letters
 * - Alphanumeric codes, SKUs, and model references (e.g. W572 <-> Z572, MAE-ROB-001)
 * - Multiple barcodes per product (split by comma, space, slash, semicolon)
 * - Trailing checksum tolerance (12 vs 13 digits, 7 vs 8 digits)
 * - Punctuation stripping and casing
 */
export function isProductBarcodeMatch(
  product: Product,
  scannedCode: string,
  scanInfo?: LastScanInfo | null
): boolean {
  if (!product || !scannedCode) return false;

  // 1. Gather all scanned candidate strings
  const scanCandidates = new Set<string>();
  const addScanCand = (s?: string) => {
    if (!s) return;
    const clean = s.trim();
    if (!clean) return;
    scanCandidates.add(clean.toLowerCase());
    const strippedPunct = clean.toLowerCase().replace(/[-\s._/:]/g, '');
    if (strippedPunct) {
      scanCandidates.add(strippedPunct);
      const unpadded = strippedPunct.replace(/^0+/, '');
      if (unpadded) scanCandidates.add(unpadded);
    }
  };

  addScanCand(scannedCode);
  if (scanInfo) {
    addScanCand(scanInfo.decoded);
    addScanCand(scanInfo.raw);
    if (scanInfo.alternatives && scanInfo.alternatives.length > 0) {
      scanInfo.alternatives.forEach(alt => addScanCand(alt));
    }
  }

  // Also expand alternatives dynamically
  const dynamicAlts = generateBarcodeAlternatives(scannedCode, scanInfo?.raw || '');
  dynamicAlts.forEach(alt => addScanCand(alt));

  // 2. Gather all product candidate strings (barcode, SKU, name)
  const productCandidates = new Set<string>();
  const addProdCand = (s?: string) => {
    if (!s) return;
    const clean = s.trim();
    if (!clean) return;
    productCandidates.add(clean.toLowerCase());
    const strippedPunct = clean.toLowerCase().replace(/[-\s._/:]/g, '');
    if (strippedPunct) {
      productCandidates.add(strippedPunct);
      const unpadded = strippedPunct.replace(/^0+/, '');
      if (unpadded) productCandidates.add(unpadded);
    }

    // Also expand with alternatives for stored product barcode / SKU
    const alts = generateBarcodeAlternatives(clean);
    alts.forEach(a => {
      productCandidates.add(a.toLowerCase());
      const pClean = a.toLowerCase().replace(/[-\s._/:]/g, '');
      if (pClean) {
        productCandidates.add(pClean);
        const unp = pClean.replace(/^0+/, '');
        if (unp) productCandidates.add(unp);
      }
    });
  };

  // Add SKU
  addProdCand(product.sku);

  // Add Barcode(s) - split by commas, semicolons, slashes, or whitespace if multiple
  if (product.barcode) {
    const rawBar = product.barcode.trim();
    addProdCand(rawBar);
    const subBars = rawBar.split(/[,;\s|/]+/);
    subBars.forEach(b => {
      if (b.trim()) addProdCand(b.trim());
    });
  }

  // Add Product Name exact/cleaned match if >= 3 chars
  if (product.name) {
    const n = product.name.toLowerCase().trim();
    productCandidates.add(n);
    productCandidates.add(n.replace(/[-\s._/:]/g, ''));
  }

  // 3. Fast Exact / Normalized Set Intersection
  for (const s of scanCandidates) {
    if (productCandidates.has(s)) {
      return true;
    }
  }

  // 4. Check digit fuzzy match (1 digit difference at the end for EAN/UPC)
  for (const s of scanCandidates) {
    if (s.length >= 7 && /^\d+$/.test(s)) {
      for (const p of productCandidates) {
        if (p.length >= 7 && /^\d+$/.test(p)) {
          if (s.length === p.length + 1 && s.startsWith(p)) return true;
          if (p.length === s.length + 1 && p.startsWith(s)) return true;
        }
      }
    }
  }

  return false;
}

type ScanCallback = (barcode: string, scanInfo: LastScanInfo) => void;
type RawKeyCallback = (event: RawKeyStrokeEvent) => void;
type FocusCallback = (isFocused: boolean) => void;

class UsbBarcodeScannerService {
  private settings: UsbScannerSettings;
  private listeners: Set<ScanCallback> = new Set();
  private rawKeyListeners: Set<RawKeyCallback> = new Set();
  private focusListeners: Set<FocusCallback> = new Set();

  private keyBuffer: { key: string; code: string; time: number }[] = [];
  private autoSubmitTimer: ReturnType<typeof setTimeout> | null = null;
  private bufferExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastScanInfo: LastScanInfo | null = null;
  private lastEnterTimestamp = 0;
  private isInitialized = false;
  private windowFocused = true;

  constructor() {
    this.settings = this.loadSettings();
    if (typeof window !== 'undefined') {
      this.init();
    }
  }

  private loadSettings(): UsbScannerSettings {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage error
    }
    return { ...DEFAULT_SETTINGS };
  }

  public saveSettings(newSettings: Partial<UsbScannerSettings>) {
    this.settings = { ...this.settings, ...newSettings };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {}
  }

  public getSettings(): UsbScannerSettings {
    return { ...this.settings };
  }

  public getLastScanInfo(): LastScanInfo | null {
    return this.lastScanInfo;
  }

  public isWindowFocused(): boolean {
    if (typeof document !== 'undefined') {
      return document.hasFocus();
    }
    return this.windowFocused;
  }

  public focusApplication() {
    if (typeof window !== 'undefined') {
      try {
        window.focus();
        document.body?.focus();
      } catch {}
      this.setWindowFocused(true);
    }
  }

  public onFocusChange(callback: FocusCallback): () => void {
    this.focusListeners.add(callback);
    // Emit immediate current state
    callback(this.isWindowFocused());
    return () => {
      this.focusListeners.delete(callback);
    };
  }

  private setWindowFocused(focused: boolean) {
    if (this.windowFocused !== focused) {
      this.windowFocused = focused;
      this.focusListeners.forEach((cb) => {
        try {
          cb(focused);
        } catch {}
      });
    }
  }

  public subscribe(callback: ScanCallback): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  public subscribeRawKeys(callback: RawKeyCallback): () => void {
    this.rawKeyListeners.add(callback);
    return () => {
      this.rawKeyListeners.delete(callback);
    };
  }

  public notifyListeners(barcode: string, info: LastScanInfo) {
    this.listeners.forEach((cb) => {
      try {
        cb(barcode, info);
      } catch (err) {
        console.error('Erreur listener scanner:', err);
      }
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bizpilot:usb-barcode-scanned', {
          detail: { barcode, scanInfo: info },
        })
      );
    }
  }

  public playBeep() {
    if (this.settings.enableSound) {
      soundEffects.playBarcodeBeep();
    }
  }

  public playError() {
    if (this.settings.enableSound) {
      soundEffects.playBarcodeError();
    }
  }

  private init() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    // Use a single capture-phase listener on window (registering on both window and document caused every keystroke to fire twice!)
    window.addEventListener('keydown', this.handleKeyDown, { capture: true, passive: false });

    // Window focus tracking
    window.addEventListener('focus', () => this.setWindowFocused(true));
    window.addEventListener('blur', () => this.setWindowFocused(false));
    document.addEventListener('visibilitychange', () => {
      this.setWindowFocused(!document.hidden && document.hasFocus());
    });
    // On click anywhere in the window, restore active focus
    window.addEventListener('click', () => {
      this.setWindowFocused(true);
    }, { passive: true });
  }

  private lastCommittedCode = '';
  private lastCommittedTime = 0;

  private setNativeInputValue(inputElem: HTMLInputElement | HTMLTextAreaElement, value: string) {
    try {
      const proto = inputElem.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && descriptor.set) {
        descriptor.set.call(inputElem, value);
      } else {
        inputElem.value = value;
      }
    } catch {
      inputElem.value = value;
    }
    inputElem.dispatchEvent(new Event('input', { bubbles: true }));
    inputElem.dispatchEvent(new Event('change', { bubbles: true }));
  }

  private commitScan = (terminator: 'enter' | 'tab' | 'timeout' | 'manual', originatingEvent?: KeyboardEvent) => {
    if (this.autoSubmitTimer) {
      clearTimeout(this.autoSubmitTimer);
      this.autoSubmitTimer = null;
    }
    if (this.bufferExpiryTimer) {
      clearTimeout(this.bufferExpiryTimer);
      this.bufferExpiryTimer = null;
    }

    if (this.keyBuffer.length < this.settings.minBarcodeLength) {
      this.keyBuffer = [];
      return;
    }

    const now = performance.now();
    const firstTime = this.keyBuffer[0].time;
    const totalDuration = now - firstTime;
    const intervals: number[] = [];
    for (let i = 1; i < this.keyBuffer.length; i++) {
      intervals.push(this.keyBuffer[i].time - this.keyBuffer[i - 1].time);
    }

    // Wireless / Bluetooth wake-up adjustment:
    // If the scanner had a wake-up lag on the first character, exclude intervals[0] if we have >= 4 chars
    const burstIntervals = intervals.length >= 3 ? intervals.slice(1) : intervals;
    const avgInterval = burstIntervals.length > 0 
      ? burstIntervals.reduce((a, b) => a + b, 0) / burstIntervals.length 
      : 0;

    // Physical barcode scanners send characters in rapid bursts.
    // Inside inputs, stay strict (<= 65ms average, or <= 85ms with >= 80% fast intervals for Bluetooth scanners).
    const fastRatioStrict = burstIntervals.length > 0
      ? burstIntervals.filter(d => d <= 55).length / burstIntervals.length
      : 1;
    const isHardwareSpeed = avgInterval <= 65 || (avgInterval <= 85 && fastRatioStrict >= 0.8 && this.keyBuffer.length >= 6);
    const isFastRatio = burstIntervals.length > 0 ? (burstIntervals.filter(d => d <= 60).length / burstIntervals.length) >= 0.7 : true;

    const target = (originatingEvent?.target || document.activeElement) as HTMLElement | null;
    const isInsideInput = !!(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));

    // If user is typing inside an input field, it MUST be a hardware burst to be considered a scan.
    // If it's normal human typing, abort immediately and DO NOT modify the input!
    const isKeyboardWedge = isHardwareSpeed || (!isInsideInput && (avgInterval <= this.settings.maxIntervalMs || (isFastRatio && avgInterval <= 180)));

    if (isInsideInput && !isHardwareSpeed) {
      this.keyBuffer = [];
      return;
    }

    if (terminator === 'timeout' && (isInsideInput || !isHardwareSpeed || this.keyBuffer.length < this.settings.minBarcodeLength)) {
      this.keyBuffer = [];
      return;
    }

    if ((terminator === 'enter' || terminator === 'tab') && isInsideInput && !isHardwareSpeed) {
      this.keyBuffer = [];
      return;
    }

    // Build raw & code-based strings
    let rawBarcode = '';
    let codeBasedBarcode = '';

    for (const item of this.keyBuffer) {
      rawBarcode += item.key;
      if (item.code.startsWith('Digit')) {
        codeBasedBarcode += item.code.replace('Digit', '');
      } else if (item.code.startsWith('Numpad')) {
        codeBasedBarcode += item.code.replace('Numpad', '');
      } else if (item.code.startsWith('Key')) {
        codeBasedBarcode += item.code.replace('Key', '');
      } else {
        codeBasedBarcode += item.key;
      }
    }

    // Apply AZERTY normalization & AIM stripping
    const strippedRaw = stripAimAndControlChars(rawBarcode);
    let finalDecoded = normalizeBarcode(strippedRaw || rawBarcode, this.settings.azertyAutoFix, true);

    if (/^\d+$/.test(codeBasedBarcode) && !/^\d+$/.test(finalDecoded)) {
      finalDecoded = codeBasedBarcode;
    }
    const azertyFixed = finalDecoded !== rawBarcode;

    const alternatives = generateBarcodeAlternatives(rawBarcode, codeBasedBarcode);
    if (finalDecoded && !alternatives.includes(finalDecoded)) {
      alternatives.unshift(finalDecoded);
    }

    const scanInfo: LastScanInfo = {
      raw: rawBarcode,
      decoded: finalDecoded,
      charCount: this.keyBuffer.length,
      durationMs: Math.round(totalDuration),
      avgIntervalMs: Math.round(avgInterval * 10) / 10,
      timestamp: Date.now(),
      isKeyboardWedge,
      terminator,
      azertyFixed,
      alternatives,
    };

    // Hardware scanner burst confirmed
    if (isKeyboardWedge || isHardwareSpeed) {
      if (originatingEvent) {
        if (originatingEvent.cancelable) originatingEvent.preventDefault();
        originatingEvent.stopPropagation();
      }

      // Only clean up the input if the text in it actually matches or ends with the scanned barcode
      if (isInsideInput && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        const inputElem = target as HTMLInputElement | HTMLTextAreaElement;
        const val = inputElem.value || '';
        const matchesBarcode = val === rawBarcode || val === finalDecoded;
        const endsWithBarcode = (rawBarcode && val.endsWith(rawBarcode)) || (finalDecoded && val.endsWith(finalDecoded));

        if (matchesBarcode) {
          this.setNativeInputValue(inputElem, '');
        } else if (endsWithBarcode) {
          const toRemove = (rawBarcode && val.endsWith(rawBarcode)) ? rawBarcode.length : finalDecoded.length;
          this.setNativeInputValue(inputElem, val.slice(0, -toRemove));
        }
      }

      // Debounce protection
      const nowTs = Date.now();
      if (finalDecoded === this.lastCommittedCode && nowTs - this.lastCommittedTime < 350) {
        this.keyBuffer = [];
        return;
      }
      this.lastCommittedCode = finalDecoded;
      this.lastCommittedTime = nowTs;

      this.lastScanInfo = scanInfo;
      this.keyBuffer = [];
      this.notifyListeners(finalDecoded, scanInfo);
      return;
    }

    this.keyBuffer = [];
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (!this.settings.enabled) return;

    // Ignore held-down key auto-repeats and IME composition events
    if (e.repeat || e.isComposing) return;

    // Ignore modifier keys alone
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Dead', 'Unidentified'].includes(e.key)) {
      return;
    }

    // Navigation/editing keys cancel any pending scan buffer
    if (['Backspace', 'Delete', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      this.keyBuffer = [];
      if (this.autoSubmitTimer) clearTimeout(this.autoSubmitTimer);
      if (this.bufferExpiryTimer) clearTimeout(this.bufferExpiryTimer);
      return;
    }

    const target = (e.target || document.activeElement) as HTMLElement | null;
    const isTargetInput = !!(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));

    const now = performance.now();

    // Check for Enter key across all browser/OS quirks (including carriage return \r and linefeed \n)
    const isEnterKey = 
      e.key === 'Enter' || 
      e.key === 'Return' || 
      e.key === '\r' || 
      e.key === '\n' || 
      e.code === 'Enter' || 
      e.code === 'NumpadEnter' ||
      e.keyCode === 13 ||
      e.which === 13;

    // Prevent duplicate consecutive \n if scanner sends \r\n (CR+LF)
    if (isEnterKey && now - this.lastEnterTimestamp < 60) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      return;
    }

    const isTabKey = e.key === 'Tab' || e.code === 'Tab' || e.keyCode === 9 || e.which === 9;

    // 1. Scanner Suffix: Enter or Tab
    if (isEnterKey || isTabKey) {
      this.lastEnterTimestamp = now;

      // If user is inside an input, verify if the buffer was a rapid hardware burst
      if (isTargetInput) {
        const rawIntervals = this.keyBuffer.length > 1 ? this.keyBuffer.slice(1).map((k, idx) => k.time - this.keyBuffer[idx].time) : [];
        const intervals = rawIntervals.length >= 3 ? rawIntervals.slice(1) : rawIntervals;
        const avg = intervals.length > 0 ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0;
        const fastRatio = intervals.length > 0 ? intervals.filter(d => d <= 55).length / intervals.length : 1;
        const isHardwareBurst = this.keyBuffer.length >= this.settings.minBarcodeLength && (avg <= 65 || (avg <= 85 && fastRatio >= 0.8 && this.keyBuffer.length >= 6));

        if (!isHardwareBurst) {
          // Normal human pressed Enter on an input - let the input handle it naturally!
          this.keyBuffer = [];
          if (this.autoSubmitTimer) clearTimeout(this.autoSubmitTimer);
          if (this.bufferExpiryTimer) clearTimeout(this.bufferExpiryTimer);
          return;
        }
      }

      if (this.keyBuffer.length >= this.settings.minBarcodeLength) {
        this.commitScan(isEnterKey ? 'enter' : 'tab', e);
        return;
      }
      this.keyBuffer = [];
      if (this.autoSubmitTimer) clearTimeout(this.autoSubmitTimer);
      if (this.bufferExpiryTimer) clearTimeout(this.bufferExpiryTimer);
      return;
    }

    // 2. Printable character extraction (handles both e.key and fallback e.code)
    let charToRecord = '';
    if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      charToRecord = e.key;
    } else if (e.code) {
      if (e.code.startsWith('Digit')) {
        charToRecord = e.code.replace('Digit', '');
      } else if (e.code.startsWith('Numpad') && e.code.length === 7) {
        charToRecord = e.code.replace('Numpad', '');
      } else if (e.code.startsWith('Key')) {
        charToRecord = e.code.replace('Key', '').toLowerCase();
      } else if (e.code === 'Minus') {
        charToRecord = '-';
      } else if (e.code === 'Slash') {
        charToRecord = '/';
      }
    }

    if (charToRecord) {
      let intervalWithLast = 0;
      if (this.keyBuffer.length > 0) {
        const lastKey = this.keyBuffer[this.keyBuffer.length - 1];
        intervalWithLast = now - lastKey.time;

        // If pause is longer than 450ms, it's a new scan sequence
        if (intervalWithLast > Math.max(450, this.settings.maxIntervalMs * 3.5)) {
          this.keyBuffer = [];
        }

        // If inside an input field and typing interval is human speed (> 90ms), reset buffer
        if (isTargetInput && intervalWithLast > 90) {
          this.keyBuffer = [];
        }
      }

      this.keyBuffer.push({
        key: charToRecord,
        code: e.code || '',
        time: now,
      });

      // Broadcast raw key to diagnostic monitors
      const currentRawString = this.keyBuffer.map(k => k.key).join('');
      if (this.rawKeyListeners.size > 0) {
        const rawEvent: RawKeyStrokeEvent = {
          key: charToRecord,
          code: e.code || '',
          intervalMs: Math.round(intervalWithLast * 10) / 10,
          timestamp: Date.now(),
          currentBuffer: currentRawString,
        };
        this.rawKeyListeners.forEach(listener => {
          try {
            listener(rawEvent);
          } catch {}
        });
      }

      // Reset auto-commit timeout for hardware scanners WITHOUT Enter suffix
      // Never auto-submit on timeout while typing inside an input field!
      if (this.autoSubmitTimer) clearTimeout(this.autoSubmitTimer);
      if (!isTargetInput && this.settings.autoSubmitOnTimeout && this.keyBuffer.length >= this.settings.minBarcodeLength) {
        this.autoSubmitTimer = setTimeout(() => {
          this.commitScan('timeout');
        }, this.settings.suffixTimeoutMs);
      }

      // Safety expiration timer if keys are abandoned
      if (this.bufferExpiryTimer) clearTimeout(this.bufferExpiryTimer);
      this.bufferExpiryTimer = setTimeout(() => {
        this.keyBuffer = [];
      }, 700);
    }
  };

  /**
   * Simulates or tests a scan manually (useful for testing or on-screen barcode buttons)
   */
  public simulateScan(barcode: string) {
    const clean = normalizeBarcode(barcode, this.settings.azertyAutoFix);
    const alternatives = generateBarcodeAlternatives(barcode, clean);
    const info: LastScanInfo = {
      raw: barcode,
      decoded: clean,
      charCount: clean.length,
      durationMs: 42,
      avgIntervalMs: 3.2,
      timestamp: Date.now(),
      isKeyboardWedge: true,
      terminator: 'manual',
      azertyFixed: clean !== barcode,
      alternatives,
    };
    this.lastScanInfo = info;
    this.notifyListeners(clean, info);
  }
}

export const usbBarcodeScanner = new UsbBarcodeScannerService();
