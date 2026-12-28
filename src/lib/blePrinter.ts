// ESC/POS Command Generator and Web Bluetooth POS-80 / POS-58 Printer Handler
import { Business, Avoir } from '../types';

export interface BluetoothPrinterDevice {
  device: any;
  characteristic: any;
  name: string;
}

// ESC/POS Byte Commands
export const ESC = 0x1B;
export const GS = 0x1D;
export const LF = 0x0A;

export class EscPosEncoder {
  private buffer: number[] = [];

  constructor() {
    this.initialize();
  }

  // Initialize printer
  initialize(): this {
    this.buffer.push(ESC, 0x40); // ESC @
    return this;
  }

  // Alignment: 'left' | 'center' | 'right'
  align(alignment: 'left' | 'center' | 'right'): this {
    const val = alignment === 'center' ? 1 : alignment === 'right' ? 2 : 0;
    this.buffer.push(ESC, 0x61, val);
    return this;
  }

  // Text formatting
  bold(enable: boolean): this {
    this.buffer.push(ESC, 0x45, enable ? 1 : 0);
    return this;
  }

  // Double strike for extra dark bold print on thermal paper
  doubleStrike(enable: boolean): this {
    this.buffer.push(ESC, 0x47, enable ? 1 : 0);
    return this;
  }

  underline(enable: boolean): this {
    this.buffer.push(ESC, 0x2D, enable ? 1 : 0);
    return this;
  }

  // Double height & width (mode: 0=normal, 1=double-height, 2=double-width, 3=both)
  textSize(widthMultiplier: 1 | 2, heightMultiplier: 1 | 2): this {
    const width = widthMultiplier === 2 ? 1 : 0;
    const height = heightMultiplier === 2 ? 1 : 0;
    const size = (width << 4) | height;
    this.buffer.push(GS, 0x21, size);
    return this;
  }

  // Add line feed
  lineFeed(lines = 1): this {
    for (let i = 0; i < lines; i++) {
      this.buffer.push(LF);
    }
    return this;
  }

  // Raw text (latin1 encoded for French accents & currency)
  text(str: string): this {
    // Normalize string to replace unsupported special unicode with ASCII equivalents
    const normalized = str
      .replace(/[\u202F\u00A0]/g, ' ') // Replace non-breaking spaces with normal spaces
      .replace(/é/g, 'e')
      .replace(/è/g, 'e')
      .replace(/ê/g, 'e')
      .replace(/ë/g, 'e')
      .replace(/à/g, 'a')
      .replace(/â/g, 'a')
      .replace(/î/g, 'i')
      .replace(/ï/g, 'i')
      .replace(/ô/g, 'o')
      .replace(/ù/g, 'u')
      .replace(/û/g, 'u')
      .replace(/ç/g, 'c')
      .replace(/É/g, 'E')
      .replace(/È/g, 'E')
      .replace(/Ê/g, 'E')
      .replace(/À/g, 'A')
      .replace(/Ç/g, 'C')
      .replace(/•/g, '-');

    for (let i = 0; i < normalized.length; i++) {
      const code = normalized.charCodeAt(i);
      this.buffer.push(code <= 255 ? code : 63); // ? for unknown
    }
    return this;
  }

  // Print text with line feed
  textLine(str = ''): this {
    if (str) this.text(str);
    this.buffer.push(LF);
    return this;
  }

  // 2-column row format for 80mm (approx 48 chars) or 58mm (approx 32 chars)
  row(left: string, right: string, width = 42): this {
    const cleanLeft = left.trim();
    const cleanRight = right.trim();
    const spaces = Math.max(1, width - cleanLeft.length - cleanRight.length);
    const line = cleanLeft + ' '.repeat(spaces) + cleanRight;
    this.textLine(line);
    return this;
  }

  // Separator line
  divider(char = '-', width = 42): this {
    this.textLine(char.repeat(width));
    return this;
  }

  // Cut paper (GS V 66 0)
  cut(): this {
    this.lineFeed(3);
    this.buffer.push(GS, 0x56, 0x42, 0x00);
    return this;
  }

  // 1D Barcode (CODE39)
  barcode(data: string, type: 'CODE39' = 'CODE39', height = 55): this {
    // GS h height (1 - 255)
    this.buffer.push(GS, 0x68, Math.min(Math.max(height, 20), 200));
    // GS w width module (2 or 3)
    this.buffer.push(GS, 0x77, 2);
    // GS H text position (2 = below barcode, 0 = none)
    this.buffer.push(GS, 0x48, 2);
    // GS f font (0 = Font A)
    this.buffer.push(GS, 0x66, 0);

    const cleanData = data.toUpperCase().trim();
    if (type === 'CODE39') {
      // CODE39: GS k 4 <data> 0x00
      this.buffer.push(GS, 0x6B, 4);
      for (let i = 0; i < cleanData.length; i++) {
        const code = cleanData.charCodeAt(i);
        this.buffer.push(code);
      }
      this.buffer.push(0x00);
    }
    return this;
  }

  // Cash drawer kick-out pulse (ESC p m t1 t2 and/or DLE DC4 real-time kick)
  // Connects via RJ11 / RJ12 from receipt printer to cash drawer
  openDrawer(
    pin: 0 | 1 = 0,
    pulseDurationTicks: number = 50,
    pulseMode: 'esc_p' | 'dle_dc4' | 'both' = 'esc_p'
  ): this {
    const t1 = Math.max(10, Math.min(255, Math.round(pulseDurationTicks)));
    const t2 = Math.max(t1, Math.min(255, 250));
    if (pulseMode === 'esc_p' || pulseMode === 'both') {
      // ESC p m t1 t2 (pulse ON = t1 * 2ms, OFF = t2 * 2ms)
      this.buffer.push(ESC, 0x70, pin, t1, t2);
    }
    if (pulseMode === 'dle_dc4' || pulseMode === 'both') {
      // Real-time pulse DLE DC4 1 m t (t * 100ms, clamped 1..8)
      const rtTicks = Math.max(1, Math.min(8, Math.round((t1 * 2) / 100)));
      this.buffer.push(0x10, 0x14, 0x01, pin, rtTicks);
    }
    return this;
  }

  // Get raw Uint8Array
  encode(): Uint8Array {
    return new Uint8Array(this.buffer);
  }
}

// Web Bluetooth BLE POS Printer Manager with High-Speed Pairing & Cached GATT Discovery
class BluetoothPosPrinter {
  private device: any = null;
  private characteristic: any = null;
  private isConnecting: boolean = false;
  private connectionPromise: Promise<{ name: string }> | null = null;

  // Storage keys for persistent printer profiling
  private readonly STORAGE_KEYS = {
    DEVICE_ID: 'bizpilot_ble_device_id',
    DEVICE_NAME: 'bizpilot_ble_device_name',
    SERVICE_UUID: 'bizpilot_ble_service_uuid',
    CHAR_UUID: 'bizpilot_ble_char_uuid',
  };

  // Known Bluetooth Service UUIDs for Thermal POS printers (ordered by prevalence)
  private readonly PRINT_SERVICES = [
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // POS80 / POS58 Common BLE (most widespread)
    '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART
    '000018f0-0000-1000-8000-00805f9b34fb', // Standard Print Service (Bluetooth SIG)
    '0000ff00-0000-1000-8000-00805f9b34fb', // Common ESC/POS vendor service
    '0000ae00-0000-1000-8000-00805f9b34fb', // Android/iOS POS Mini
    '0000fee7-0000-1000-8000-00805f9b34fb', // Tencent / POS80 BLE
  ];

  // Common thermal printer name prefixes for targeted fast scanning
  private readonly PRINTER_NAME_PREFIXES = [
    'POS', 'pos', 'Printer', 'printer', 'RP', 'MTP', 'MPT',
    'XP', 'PT', 'GP', 'NT', 'ZJ', 'TM', 'BT', '58', '80',
    'Receipt', 'Thermal', 'InnerPrinter'
  ];

  isBluetoothSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  getLastPairedDeviceName(): string | null {
    try {
      return localStorage.getItem(this.STORAGE_KEYS.DEVICE_NAME) || null;
    } catch {
      return null;
    }
  }

  hasPairedPrinter(): boolean {
    try {
      return Boolean(localStorage.getItem(this.STORAGE_KEYS.DEVICE_ID));
    } catch {
      return false;
    }
  }

  // Pre-warms or verifies Bluetooth connection in background
  async ensureConnected(): Promise<boolean> {
    if (this.isConnected()) return true;
    try {
      await this.connect(false, true); // silent attempt
      return this.isConnected();
    } catch {
      return false;
    }
  }

  async connect(forceNew: boolean = false, silentOnly: boolean = false): Promise<{ name: string }> {
    if (!this.isBluetoothSupported()) {
      throw new Error("L'API Web Bluetooth n'est pas supportée par ce navigateur. Utilisez Chrome/Edge ou activez Bluetooth.");
    }

    // Return current connection immediately if already alive and valid
    if (!forceNew && this.isConnected()) {
      return { name: this.device.name || this.getLastPairedDeviceName() || 'Imprimante POS BLE' };
    }

    // Deduplicate concurrent connection attempts
    if (this.isConnecting && this.connectionPromise) {
      return this.connectionPromise;
    }

    this.isConnecting = true;
    this.connectionPromise = this.performConnect(forceNew, silentOnly);

    try {
      const result = await this.connectionPromise;
      return result;
    } finally {
      this.isConnecting = false;
      this.connectionPromise = null;
    }
  }

  private async performConnect(forceNew: boolean, silentOnly: boolean): Promise<{ name: string }> {
    try {
      let device = this.device;
      const nav = navigator as any;

      // STEP 1: Fast Instant Reconnect without browser dialog
      // If we don't force a new scan, check previously paired devices via getDevices()
      if (!forceNew && !device && typeof nav.bluetooth.getDevices === 'function') {
        try {
          const pairedDevices: any[] = await nav.bluetooth.getDevices();
          if (pairedDevices && pairedDevices.length > 0) {
            const savedId = localStorage.getItem(this.STORAGE_KEYS.DEVICE_ID);
            // Match previously used device ID, or take the first known device
            device = pairedDevices.find(d => d.id === savedId) || pairedDevices[0];
            if (device) {
              console.log(`Reconnexion ultra-rapide au périphérique déjà couplé : ${device.name || device.id}`);
            }
          }
        } catch (e) {
          console.warn('Silent device retrieval via getDevices() failed:', e);
        }
      }

      // If silentOnly is requested and we don't have a device, abort without prompting
      if (silentOnly && !device) {
        throw new Error('Aucune imprimante précédemment couplée.');
      }

      // STEP 2: Request Device with Fast Targeted Filters
      if (!device || forceNew) {
        try {
          // Fast Scan: Try targeted namePrefix filter first (scans in < 1 second!)
          const filters = this.PRINTER_NAME_PREFIXES.map(prefix => ({ namePrefix: prefix }));
          device = await nav.bluetooth.requestDevice({
            filters,
            optionalServices: this.PRINT_SERVICES,
          });
        } catch (filterErr: any) {
          // If user cancels, rethrow
          if (filterErr.name === 'NotFoundError') {
            throw new Error("Connexion annulée : aucune imprimante sélectionnée.");
          }
          // If printer doesn't match standard prefixes, fallback to acceptAllDevices
          console.warn('Targeted prefix scan failed or unsupported, trying fallback broad scan...', filterErr);
          device = await nav.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: this.PRINT_SERVICES,
          });
        }
      }

      if (!device) {
        throw new Error("Aucun périphérique Bluetooth sélectionné.");
      }

      // Setup disconnect listener
      device.addEventListener('gattserverdisconnected', () => {
        console.warn('Imprimante BLE déconnectée.');
        this.characteristic = null;
      });

      this.device = device;

      // Persist device identity
      try {
        if (device.id) localStorage.setItem(this.STORAGE_KEYS.DEVICE_ID, device.id);
        if (device.name) localStorage.setItem(this.STORAGE_KEYS.DEVICE_NAME, device.name);
      } catch {}

      // STEP 3: Connect to GATT Server
      const server = device.gatt.connected ? device.gatt : await device.gatt.connect();

      // STEP 4: Lightning-Fast Characteristic Discovery
      let writeChar: any = null;
      let usedServiceUuid = '';

      // 4A: Check cached service and characteristic UUIDs (sub-50ms shortcut!)
      const cachedServiceUuid = localStorage.getItem(this.STORAGE_KEYS.SERVICE_UUID);
      const cachedCharUuid = localStorage.getItem(this.STORAGE_KEYS.CHAR_UUID);

      if (cachedServiceUuid && cachedCharUuid) {
        try {
          const cachedService = await server.getPrimaryService(cachedServiceUuid);
          const cachedChar = await cachedService.getCharacteristic(cachedCharUuid);
          if (cachedChar && (cachedChar.properties.write || cachedChar.properties.writeWithoutResponse)) {
            writeChar = cachedChar;
            usedServiceUuid = cachedServiceUuid;
          }
        } catch (cacheErr) {
          console.log('Cached GATT profile mismatch or stale, running direct targeted discovery...');
        }
      }

      // 4B: Fast Priority Scanning (checks known POS printer services in order)
      if (!writeChar) {
        for (const serviceUuid of this.PRINT_SERVICES) {
          try {
            const service = await server.getPrimaryService(serviceUuid);
            const characteristics = await service.getCharacteristics();
            for (const char of characteristics) {
              if (char.properties.writeWithoutResponse || char.properties.write) {
                writeChar = char;
                usedServiceUuid = serviceUuid;
                // Cache this working characteristic for all future prints!
                try {
                  localStorage.setItem(this.STORAGE_KEYS.SERVICE_UUID, serviceUuid);
                  localStorage.setItem(this.STORAGE_KEYS.CHAR_UUID, char.uuid);
                } catch {}
                break;
              }
            }
            if (writeChar) break;
          } catch {
            // Service not present on this device, continue to next
          }
        }
      }

      // 4C: Broad Discovery fallback only if priority list did not find a writable channel
      if (!writeChar) {
        try {
          const services = await server.getPrimaryServices();
          for (const service of services) {
            try {
              const characteristics = await service.getCharacteristics();
              for (const char of characteristics) {
                if (char.properties.writeWithoutResponse || char.properties.write) {
                  writeChar = char;
                  usedServiceUuid = service.uuid;
                  try {
                    localStorage.setItem(this.STORAGE_KEYS.SERVICE_UUID, service.uuid);
                    localStorage.setItem(this.STORAGE_KEYS.CHAR_UUID, char.uuid);
                  } catch {}
                  break;
                }
              }
              if (writeChar) break;
            } catch {}
          }
        } catch (broadErr) {
          console.warn('Broad discovery error:', broadErr);
        }
      }

      if (!writeChar) {
        throw new Error("Impossible d'identifier le canal d'écriture thermique sur cette imprimante.");
      }

      this.characteristic = writeChar;
      return { name: device.name || 'Imprimante POS-80 BLE' };

    } catch (err: any) {
      if (err.name === 'NotFoundError') {
        throw new Error("Connexion annulée : aucune imprimante sélectionnée.");
      }
      throw new Error(`Erreur Bluetooth: ${err.message || err}`);
    }
  }

  // Reliable chunked data transmission respecting printer's advertised write mode (20-byte BLE MTU standard)
  async printData(data: Uint8Array): Promise<void> {
    if (!this.isConnected()) {
      await this.connect(false);
    }

    if (!this.characteristic) {
      throw new Error("Imprimante non connectée.");
    }

    // Standard BLE characteristic payload size is 20 bytes for maximum universal printer compatibility
    const CHUNK_SIZE = 20;
    const canWriteWithoutResponse = Boolean(this.characteristic.properties?.writeWithoutResponse);
    const canWriteWithResponse = Boolean(this.characteristic.properties?.write);

    try {
      for (let i = 0; i < data.length; i += CHUNK_SIZE) {
        const chunk = data.slice(i, i + CHUNK_SIZE);
        if (canWriteWithoutResponse && typeof this.characteristic.writeValueWithoutResponse === 'function') {
          await this.characteristic.writeValueWithoutResponse(chunk);
          await new Promise((r) => setTimeout(r, 8));
        } else if (canWriteWithResponse || typeof this.characteristic.writeValue === 'function') {
          await this.characteristic.writeValue(chunk);
          await new Promise((r) => setTimeout(r, 12));
        } else {
          // Fallback to writeValueWithoutResponse if available
          await this.characteristic.writeValueWithoutResponse(chunk);
          await new Promise((r) => setTimeout(r, 8));
        }
      }
    } catch (err: any) {
      console.warn('Bluetooth write interrupted, connection invalidated:', err);
      this.characteristic = null;
      if (this.device && this.device.gatt) {
        try { await this.device.gatt.disconnect(); } catch (e) {}
      }
      this.device = null;
      throw new Error(`Erreur transmission Bluetooth: ${err.message || err}. Veuillez reconnecter l'imprimante.`);
    }
  }

  async disconnect(): Promise<void> {
    if (this.device && this.device.gatt?.connected) {
      try {
        await this.device.gatt.disconnect();
      } catch {}
    }
    this.device = null;
    this.characteristic = null;
  }

  // Forgets the stored printer credentials to allow fresh pairing
  clearSavedPrinter(): void {
    try {
      localStorage.removeItem(this.STORAGE_KEYS.DEVICE_ID);
      localStorage.removeItem(this.STORAGE_KEYS.DEVICE_NAME);
      localStorage.removeItem(this.STORAGE_KEYS.SERVICE_UUID);
      localStorage.removeItem(this.STORAGE_KEYS.CHAR_UUID);
    } catch {}
    this.disconnect();
  }

  isConnected(): boolean {
    return Boolean(this.device && this.device.gatt && this.device.gatt.connected && this.characteristic);
  }

  getConnectedDeviceName(): string | null {
    return this.device?.name || this.getLastPairedDeviceName() || null;
  }

  getActiveConnectedDeviceName(): string | null {
    return this.isConnected() ? (this.device?.name || this.getLastPairedDeviceName() || 'POS-80 BLE') : null;
  }

  // Trigger cash drawer kick-out command via connected Bluetooth POS Printer
  async kickDrawer(
    pin: 0 | 1 = 0,
    pulseDurationTicks: number = 50,
    pulseMode: 'esc_p' | 'dle_dc4' | 'both' = 'esc_p'
  ): Promise<boolean> {
    if (!this.isConnected()) return false;
    const encoder = new EscPosEncoder();
    encoder.openDrawer(pin, pulseDurationTicks, pulseMode);
    await this.printData(encoder.encode());
    return true;
  }
}

export const blePrinter = new BluetoothPosPrinter();

export interface AvoirEscPosPrintOptions {
  paperWidth?: '80mm' | '58mm';
  autoCut?: boolean;
  openDrawer?: boolean;
  kickDrawer?: boolean;
}

/**
 * Builds the complete ESC/POS binary command stream for an Avoir / Store Credit voucher.
 * Strictly respects commercial standards and requirements:
 * - Numéro d'avoir mis en évidence (caractères géants 2x2, centré, encadré)
 * - Montant d'avoir clairement mis en valeur (caractères géants 2x2, encadré double filet)
 * - Mention obligatoire réglementaire et contractuelle (à faire valoir sur un prochain achat, présentation obligatoire)
 * - En-tête commerçant complet (Raison sociale, IFU, Tél, Ville)
 * - Traçabilité (Date et heure d'émission, Nom du caissier, Ticket vente d'origine, Bénéficiaire)
 * - Code-barres 1D standard (CODE39) pour lecture douchette optique en caisse
 * - Coupe de papier automatique ESC/POS
 */
export function buildAvoirEscPosBuffer(
  avoir: Avoir,
  business: Business,
  options: AvoirEscPosPrintOptions = {}
): Uint8Array {
  const is58mm = options.paperWidth === '58mm';
  const lineWidth = is58mm ? 32 : 42;
  const encoder = new EscPosEncoder();

  encoder.initialize();

  // Optionnel : ouverture du tiroir caisse
  if (options.openDrawer || options.kickDrawer) {
    encoder.openDrawer(0);
  }

  // 1. En-tête Commerçant (Centré, Gras, Grand)
  encoder.align('center');
  encoder.bold(true).doubleStrike(true).textSize(2, 2);
  encoder.textLine(business.name.toUpperCase());
  encoder.textSize(1, 1).bold(false).doubleStrike(false);

  if (business.sector) encoder.textLine(business.sector);
  if (business.city) encoder.textLine(business.city);
  if (business.phone) encoder.textLine(`Tel : ${business.phone}`);
  if (business.ifu) encoder.textLine(`N IFU : ${business.ifu}`);
  encoder.divider('-', lineWidth);

  // 2. Titre & Numéro du Titre (Numéro d'avoir mis en valeur)
  encoder.bold(true).doubleStrike(true);
  encoder.textLine('RECONNAISSANCE DE DETTE');
  encoder.textSize(1, 2);
  encoder.textLine('*** BON D\'AVOIR ***');
  encoder.textSize(2, 2);
  encoder.textLine(avoir.numero);
  encoder.textSize(1, 1).bold(false).doubleStrike(false);
  encoder.textLine('RELIQUAT MONNAIE / AVOIR CLIENT');
  encoder.divider('-', lineWidth);

  // 3. Métadonnées d'Émission & Traçabilité Caisse
  encoder.align('left');
  const d = new Date(avoir.dateCreation);
  const dateFormatted = `${d.toLocaleDateString('fr-FR')} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  encoder.row('Date :', dateFormatted, lineWidth);
  encoder.row('Caissier :', (avoir.caissierNom || 'Caisse').slice(0, lineWidth - 11), lineWidth);

  if (avoir.venteReceiptNumber) {
    encoder.row('Ticket origine :', `#${avoir.venteReceiptNumber}`, lineWidth);
  }
  if (avoir.clientNom) {
    encoder.row('Beneficiaire :', avoir.clientNom.slice(0, lineWidth - 15), lineWidth);
  }
  if (avoir.clientTel) {
    encoder.row('Telephone :', avoir.clientTel, lineWidth);
  }
  if (avoir.notes) {
    encoder.row('Motif :', avoir.notes.slice(0, lineWidth - 9), lineWidth);
  }

  // 4. Montant de l'Avoir (Mis en valeur en grands caractères)
  encoder.divider('=', lineWidth);
  encoder.align('center');
  encoder.bold(true).doubleStrike(true);
  encoder.textLine("MONTANT DE L'AVOIR :");
  encoder.textSize(2, 2);
  encoder.textLine(`${avoir.montant.toLocaleString('fr-FR')} ${business.currency}`);
  encoder.textSize(1, 1).bold(false).doubleStrike(false);
  encoder.divider('=', lineWidth);

  // 5. Mention Obligatoire Réglementaire & Conditions Légales
  encoder.align('center');
  encoder.bold(true);
  encoder.textLine('*** MENTION OBLIGATOIRE ***');
  encoder.textLine('A FAIRE VALOIR SUR UN PROCHAIN ACHAT');
  encoder.bold(false);
  encoder.textLine('Presentation obligatoire de ce ticket');
  encoder.textLine('original en caisse lors du reglement.');
  encoder.textLine('Non remboursable en especes sauf accord.');
  encoder.textLine('Valable dans tous nos points de vente.');
  encoder.divider('-', lineWidth);

  // 6. Code-barres pour Douchette / Scanner Optique Caisse
  try {
    encoder.barcode(avoir.numero, 'CODE39', 52);
  } catch {
    encoder.textLine(`* ${avoir.numero} *`);
  }
  encoder.lineFeed(1);
  encoder.textLine('Conservez precieusement ce ticket');
  encoder.textLine('BizPilot BF - Service Caisse');

  // 7. Commande de coupe papier automatique
  if (options.autoCut !== false) {
    encoder.cut();
  }

  return encoder.encode();
}

/**
 * Dedicated function to print an Avoir ticket via the existing ESC/POS printing service.
 * Supports Bluetooth ESC/POS (POS-80/POS-58) thermal printers.
 * Returns detailed status, device name, and explicit error message if failed.
 */
export async function printAvoirEscPos(
  avoir: Avoir,
  business: Business,
  options: AvoirEscPosPrintOptions = {}
): Promise<{ success: boolean; deviceName?: string; error?: string }> {
  try {
    // 1. Build the complete ESC/POS stream with number, amount, mandatory notice and barcode
    const rawData = buildAvoirEscPosBuffer(avoir, business, options);

    // 2. Ensure connection to POS Bluetooth printer
    const connectInfo = await blePrinter.connect(false);

    // 3. Transmit chunked binary data
    await blePrinter.printData(rawData);

    return {
      success: true,
      deviceName: connectInfo.name || 'Imprimante ESC/POS Thermique',
    };
  } catch (err: any) {
    console.error('Erreur impression ESC/POS ticket d\'avoir:', err);
    return {
      success: false,
      error: err.message || 'Erreur lors de la transmission à l\'imprimante thermique ESC/POS.',
    };
  }
}

/**
 * Direct ESC/POS Bluetooth thermal printing for Avoirs (Store Credit / Debt Recognition).
 * Wrapper around printAvoirEscPos for backwards compatibility.
 */
export async function printAvoirViaBluetooth(avoir: Avoir, business: Business): Promise<boolean> {
  const result = await printAvoirEscPos(avoir, business);
  if (!result.success && result.error) {
    throw new Error(result.error);
  }
  return result.success;
}

