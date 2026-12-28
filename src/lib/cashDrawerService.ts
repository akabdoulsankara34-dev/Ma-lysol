import { blePrinter, EscPosEncoder } from './blePrinter';
import { soundEffects } from './sound';

export type DrawerPulseMode = 'esc_p' | 'dle_dc4' | 'both';

export interface CashDrawerSettings {
  autoOpenOnSaleValidation: boolean;
  autoOpenOnPrint: boolean; // Ouvrir automatiquement le tiroir lors de l'impression du ticket (pilote USB / reçu)
  openOnlyOnCashOrSplit: boolean;
  soundFeedback: boolean;
  pinNumber: 0 | 1; // 0 = Pin 2, 1 = Pin 5 (connecteur RJ11/RJ12)
  pulseDurationMs: number; // Durée de l'impulsion électrique en ms (50, 100, 200)
  pulseMode: DrawerPulseMode; // Commande ESC/POS utilisée
  serialBaudRate: number; // Vitesse du port série virtuel COM / CH340
  autoPrintReceipt?: boolean;
}

export interface CashDrawerLog {
  id: string;
  timestamp: string;
  reason: string;
  paymentMethod?: string;
  saleId?: string;
  isManual: boolean;
  operatorName?: string;
  hardwareKicked?: boolean;
  hardwareSummary?: string;
}

export interface HardwareKickDetails {
  bluetooth: boolean;
  usb: boolean;
  serial: boolean;
}

export interface HardwareKickErrors {
  bluetooth?: string;
  usb?: string;
  serial?: string;
}

export interface TriggerDrawerResult {
  opened: boolean;
  skipped?: boolean;
  reason: string;
  soundPlayed: boolean;
  hardwareKicked: boolean;
  hardwareDetails: HardwareKickDetails;
  hardwareErrors: HardwareKickErrors;
}

const SETTINGS_KEY = 'bizpilot_cash_drawer_settings';
const LOGS_KEY = 'bizpilot_cash_drawer_logs';
const USB_DEVICE_KEY = 'bizpilot_usb_device_name';
const USB_VENDOR_KEY = 'bizpilot_usb_vendor_id';
const USB_PRODUCT_KEY = 'bizpilot_usb_product_id';

const DEFAULT_SETTINGS: CashDrawerSettings = {
  autoOpenOnSaleValidation: true,
  autoOpenOnPrint: true,
  openOnlyOnCashOrSplit: false,
  soundFeedback: true,
  pinNumber: 0,
  pulseDurationMs: 100,
  pulseMode: 'esc_p',
  serialBaudRate: 9600,
  autoPrintReceipt: false,
};

// Web Serial Port handle for USB / RS232 POS receipt printer / cash drawer kick box
let serialPort: any = null;

// WebUSB Device handle for direct USB ESC/POS thermal printers (POS-80, Xprinter, Epson, etc.)
let usbDevice: any = null;
let usbInterfaceNumber: number = 0;
let usbEndpointOut: number = 1;

function msToEscPosTicks(ms: number): number {
  const safeMs = Number.isFinite(ms) ? Math.max(20, Math.min(500, ms)) : 100;
  return Math.max(10, Math.min(255, Math.round(safeMs / 2)));
}

class CashDrawerManager {
  private settings: CashDrawerSettings;
  private usbDeviceName: string | null = null;
  private lastUsbError: string | null = null;
  private lastKickTimestamp = 0;
  private lastKickSaleId: string | null = null;

  constructor() {
    this.settings = this.loadSettings();
    if (typeof window !== 'undefined') {
      try {
        this.usbDeviceName = localStorage.getItem(USB_DEVICE_KEY);
      } catch {}
      // Try silent background reconnect ONLY for previously matched printer device
      this.trySilentUsbReconnect();

      // Listen for print drawer kicks dispatched from standalone child tabs/popups
      this.initCrossTabPrintKickListener();
    }
  }

  private initCrossTabPrintKickListener() {
    if (typeof window === 'undefined') return;

    // 1. Listen via storage event (cross-tab sync)
    window.addEventListener('storage', (e) => {
      if (e.key === 'bizpilot_print_kick_trigger' && e.newValue) {
        try {
          const payload = JSON.parse(e.newValue);
          this.triggerDrawerOnPrintValidation({
            receiptNumber: payload.receiptNumber,
            paymentMethod: payload.paymentMethod,
            saleId: payload.saleId,
            operatorName: 'Impression Reçu (Onglet)',
          }).catch(console.warn);
        } catch {}
      }
    });

    // 2. Listen via postMessage from standalone receipt popup window
    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'BIZPILOT_PRINT_DRAWER_KICK' && e.data.data) {
        try {
          const payload = e.data.data;
          this.triggerDrawerOnPrintValidation({
            receiptNumber: payload.receiptNumber,
            paymentMethod: payload.paymentMethod,
            saleId: payload.saleId,
            operatorName: 'Impression Reçu (Onglet)',
          }).catch(console.warn);
        } catch {}
      }
    });
  }

  loadSettings(): CashDrawerSettings {
    if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
    try {
      const stored = localStorage.getItem(SETTINGS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          pinNumber: parsed.pinNumber === 1 ? 1 : 0,
          pulseDurationMs: [50, 100, 150, 200].includes(Number(parsed.pulseDurationMs))
            ? Number(parsed.pulseDurationMs)
            : DEFAULT_SETTINGS.pulseDurationMs,
          pulseMode: ['esc_p', 'dle_dc4', 'both'].includes(parsed.pulseMode)
            ? parsed.pulseMode
            : DEFAULT_SETTINGS.pulseMode,
          serialBaudRate: [9600, 19200, 38400, 57600, 115200].includes(Number(parsed.serialBaudRate))
            ? Number(parsed.serialBaudRate)
            : DEFAULT_SETTINGS.serialBaudRate,
        };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_SETTINGS };
  }

  saveSettings(newSettings: Partial<CashDrawerSettings>) {
    this.settings = { ...this.settings, ...newSettings };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
      } catch {
        // ignore
      }
    }
    return { ...this.settings };
  }

  getSettings(): CashDrawerSettings {
    return { ...this.settings };
  }

  getLogs(): CashDrawerLog[] {
    if (typeof window === 'undefined') return [];
    try {
      const stored = localStorage.getItem(LOGS_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {
      // ignore
    }
    return [];
  }

  private addLog(log: Omit<CashDrawerLog, 'id' | 'timestamp'>) {
    if (typeof window === 'undefined') return;
    try {
      const currentLogs = this.getLogs();
      const newLog: CashDrawerLog = {
        id: `drawer_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        ...log,
      };
      const updated = [newLog, ...currentLogs].slice(0, 50); // Keep last 50 openings for audit
      localStorage.setItem(LOGS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }

  getPulseTicks(): number {
    return msToEscPosTicks(this.settings.pulseDurationMs);
  }

  // --- WebUSB API (Direct USB connection to POS thermal printers) ---
  isUsbSupported(): boolean {
    return typeof navigator !== 'undefined' && 'usb' in navigator;
  }

  isUsbConnected(): boolean {
    return Boolean(usbDevice && usbDevice.opened);
  }

  getConnectedUsbName(): string | null {
    if (this.isUsbConnected() && usbDevice) {
      return usbDevice.productName || usbDevice.manufacturerName || 'Imprimante POS USB';
    }
    return null;
  }

  getSavedUsbName(): string | null {
    return this.usbDeviceName;
  }

  getLastUsbError(): string | null {
    return this.lastUsbError;
  }

  private async trySilentUsbReconnect() {
    if (!this.isUsbSupported()) return;
    try {
      const savedVendor = Number(localStorage.getItem(USB_VENDOR_KEY) || 0);
      const savedProduct = Number(localStorage.getItem(USB_PRODUCT_KEY) || 0);
      const savedName = localStorage.getItem(USB_DEVICE_KEY) || '';
      if (!savedVendor && !savedProduct && !savedName) {
        return; // Do not blindly grab unrelated USB devices (scanners, keyboards, etc.)
      }

      const nav = navigator as any;
      if (nav.usb && nav.usb.getDevices) {
        const devices: any[] = await nav.usb.getDevices();
        const matched = devices.find((dev) => {
          if (savedVendor && savedProduct) {
            return dev.vendorId === savedVendor && dev.productId === savedProduct;
          }
          return savedName && (dev.productName === savedName || dev.manufacturerName === savedName);
        });
        if (matched) {
          await this.initializeUsbDevice(matched);
        }
      }
    } catch (err: any) {
      this.lastUsbError = err?.message || null;
    }
  }

  private async initializeUsbDevice(device: any): Promise<void> {
    this.lastUsbError = null;
    if (!device.opened) {
      await device.open();
    }
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    let foundEndpoint = false;
    let targetInterfaceNumber = 0;
    let targetEndpointNumber = 1;

    if (device.configuration && device.configuration.interfaces) {
      for (const iface of device.configuration.interfaces) {
        for (const alt of iface.alternates) {
          // Prefer printer interface class (7) if present, otherwise first bulk OUT endpoint
          for (const ep of alt.endpoints) {
            if (ep.direction === 'out') {
              if (!foundEndpoint || alt.interfaceClass === 7) {
                targetInterfaceNumber = iface.interfaceNumber;
                targetEndpointNumber = ep.endpointNumber;
                foundEndpoint = true;
                if (alt.interfaceClass === 7) break;
              }
            }
          }
          if (foundEndpoint && alt.interfaceClass === 7) break;
        }
        if (foundEndpoint && iface.alternates.some((a: any) => a.interfaceClass === 7)) break;
      }
    }

    if (!foundEndpoint) {
      try { await device.close(); } catch {}
      const msg = "Ce périphérique USB ne dispose pas de canal de sortie d'impression (endpoint OUT). Vérifiez que vous avez sélectionné l'imprimante ticket.";
      this.lastUsbError = msg;
      throw new Error(msg);
    }

    try {
      await device.claimInterface(targetInterfaceNumber);
    } catch (claimErr: any) {
      try { await device.close(); } catch {}
      const msg =
        "Port USB occupé par le pilote système (fréquent sur Windows). Utilisez l'option « Pilote d'impression USB » dans l'onglet Pilote USB & Reçu, ou installez le pilote WinUSB via Zadig pour WebUSB direct.";
      this.lastUsbError = claimErr?.message ? `${msg} (${claimErr.message})` : msg;
      throw new Error(msg);
    }

    usbDevice = device;
    usbInterfaceNumber = targetInterfaceNumber;
    usbEndpointOut = targetEndpointNumber;
    const name = device.productName || device.manufacturerName || 'Imprimante POS USB';
    this.usbDeviceName = name;
    try {
      localStorage.setItem(USB_DEVICE_KEY, name);
      if (device.vendorId) localStorage.setItem(USB_VENDOR_KEY, String(device.vendorId));
      if (device.productId) localStorage.setItem(USB_PRODUCT_KEY, String(device.productId));
    } catch {}
  }

  async connectUsb(): Promise<string> {
    if (!this.isUsbSupported()) {
      throw new Error("L'API WebUSB n'est pas supportée par ce navigateur. Utilisez Google Chrome ou Microsoft Edge sur ordinateur ou tablette Android.");
    }

    try {
      const nav = navigator as any;
      const device = await nav.usb.requestDevice({
        filters: [], // Allow selecting any connected USB POS thermal printer
      });
      await this.initializeUsbDevice(device);
      return this.getConnectedUsbName() || 'Imprimante POS USB';
    } catch (err: any) {
      if (err.name === 'NotFoundError') {
        throw new Error('Aucun périphérique USB sélectionné.');
      }
      throw new Error(err.message || `Erreur connexion USB: ${err}`);
    }
  }

  async disconnectUsb(): Promise<void> {
    if (usbDevice) {
      try {
        await usbDevice.releaseInterface(usbInterfaceNumber);
      } catch {}
      try {
        await usbDevice.close();
      } catch {}
      usbDevice = null;
    }
  }

  // --- Web Serial API (USB Virtual COM / RS232 / CH340 / CP2102) ---
  isSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  isSerialConnected(): boolean {
    return Boolean(serialPort && serialPort.readable && serialPort.writable);
  }

  async connectSerial(baudRateOverride?: number): Promise<boolean> {
    if (!this.isSerialSupported()) {
      throw new Error("L'API Web Serial n'est pas supportée par ce navigateur (utilisez Google Chrome ou Microsoft Edge).");
    }

    const baudRate = baudRateOverride || this.settings.serialBaudRate || 9600;

    try {
      if (serialPort) {
        await this.disconnectSerial();
      }
      const nav = navigator as any;
      const port = await nav.serial.requestPort();
      await port.open({ baudRate });
      serialPort = port;
      return true;
    } catch (err: any) {
      serialPort = null;
      if (err.name === 'NotFoundError') {
        throw new Error('Aucun port série sélectionné.');
      }
      throw new Error(`Erreur connexion USB/Série (${baudRate} bauds) : ${err.message || err}`);
    }
  }

  async disconnectSerial(): Promise<void> {
    if (serialPort) {
      try {
        await serialPort.close();
      } catch {
        // ignore
      }
      serialPort = null;
    }
  }

  // Send hardware kick command to direct USB
  private async sendUsbKick(pinOverride?: 0 | 1): Promise<{ ok: boolean; error?: string }> {
    if (!this.isUsbConnected()) {
      await this.trySilentUsbReconnect();
    }

    if (!this.isUsbConnected() || !usbDevice) {
      return { ok: false, error: this.lastUsbError || undefined };
    }

    try {
      const pin = pinOverride ?? this.settings.pinNumber;
      const encoder = new EscPosEncoder();
      encoder.openDrawer(pin, this.getPulseTicks(), this.settings.pulseMode);
      const data = encoder.encode();
      const transferRes = await usbDevice.transferOut(usbEndpointOut, data);
      if (transferRes && transferRes.status && transferRes.status !== 'ok') {
        return { ok: false, error: `Transfert USB incomplet (${transferRes.status}).` };
      }
      return { ok: true };
    } catch (err: any) {
      console.warn('WebUSB kick drawer error:', err);
      const errMsg = err?.message || 'Erreur écriture USB.';
      this.lastUsbError = errMsg;
      usbDevice = null;
      return { ok: false, error: errMsg };
    }
  }

  // Send hardware kick command to Web Serial
  private async sendSerialKick(pinOverride?: 0 | 1): Promise<{ ok: boolean; error?: string }> {
    if (!this.isSerialConnected() || !serialPort || !serialPort.writable) {
      return { ok: false };
    }

    let writer: any = null;
    try {
      const pin = pinOverride ?? this.settings.pinNumber;
      const encoder = new EscPosEncoder();
      encoder.openDrawer(pin, this.getPulseTicks(), this.settings.pulseMode);
      const data = encoder.encode();
      writer = serialPort.writable.getWriter();
      await writer.write(data);
      return { ok: true };
    } catch (err: any) {
      console.warn('Web Serial cash drawer kick error:', err);
      return { ok: false, error: err?.message || 'Erreur écriture port série.' };
    } finally {
      if (writer) {
        try { writer.releaseLock(); } catch {}
      }
    }
  }

  // Hardware kick pulse to open cash drawer
  async sendHardwareKick(options?: { pin?: 0 | 1 }): Promise<{
    details: HardwareKickDetails;
    errors: HardwareKickErrors;
  }> {
    const details: HardwareKickDetails = { bluetooth: false, usb: false, serial: false };
    const errors: HardwareKickErrors = {};
    const targetPin = options?.pin ?? this.settings.pinNumber;

    // 1. Send kick via connected Bluetooth POS Printer
    if (blePrinter.isConnected()) {
      try {
        details.bluetooth = await blePrinter.kickDrawer(
          targetPin,
          this.getPulseTicks(),
          this.settings.pulseMode
        );
      } catch (err: any) {
        errors.bluetooth = err?.message || 'Erreur transmission Bluetooth.';
      }
    }

    // 2. Send kick via Direct WebUSB POS Printer
    const usbRes = await this.sendUsbKick(targetPin);
    details.usb = usbRes.ok;
    if (usbRes.error) errors.usb = usbRes.error;

    // 3. Send kick via Web Serial / USB-COM POS Printer
    const serialRes = await this.sendSerialKick(targetPin);
    details.serial = serialRes.ok;
    if (serialRes.error) errors.serial = serialRes.error;

    return { details, errors };
  }

  private shouldOpenForPaymentMethod(paymentMethod?: string): boolean {
    if (!this.settings.openOnlyOnCashOrSplit) return true;
    const method = paymentMethod || 'cash';
    return method === 'cash' || method === 'split';
  }

  private isDuplicateKick(saleId?: string): boolean {
    const now = Date.now();
    if (saleId && saleId === this.lastKickSaleId && now - this.lastKickTimestamp < 1500) {
      return true;
    }
    if (!saleId && now - this.lastKickTimestamp < 500) {
      return true;
    }
    return false;
  }

  /**
   * Dedicated Trigger when a receipt print is validated
   * Respects autoOpenOnPrint and openOnlyOnCashOrSplit unless force === true.
   */
  async triggerDrawerOnPrintValidation(options: {
    saleId?: string;
    receiptNumber?: string;
    paymentMethod?: string;
    operatorName?: string;
    force?: boolean;
    skipHardwarePulse?: boolean;
  }): Promise<TriggerDrawerResult> {
    if (!options.force && !this.settings.autoOpenOnPrint) {
      return {
        opened: false,
        skipped: true,
        reason: "Ouverture à l'impression désactivée dans les paramètres.",
        soundPlayed: false,
        hardwareKicked: false,
        hardwareDetails: { bluetooth: false, usb: false, serial: false },
        hardwareErrors: {},
      };
    }

    if (!options.force && !this.shouldOpenForPaymentMethod(options.paymentMethod)) {
      return {
        opened: false,
        skipped: true,
        reason: `Ignoré : paiement ${options.paymentMethod} (seuls Espèces / Mixtes ouvrent le tiroir).`,
        soundPlayed: false,
        hardwareKicked: false,
        hardwareDetails: { bluetooth: false, usb: false, serial: false },
        hardwareErrors: {},
      };
    }

    return this.triggerDrawer({
      reason: `Validation Impression Reçu ${options.receiptNumber ? `N° ${options.receiptNumber}` : ''}`.trim(),
      paymentMethod: options.paymentMethod,
      saleId: options.saleId,
      operatorName: options.operatorName || 'Caissier',
      force: options.force,
      skipHardwarePulse: options.skipHardwarePulse,
    });
  }

  /**
   * Main Cash Drawer Trigger
   * Called automatically when a sale is validated/printed, or manually by cashier.
   * Accurately reports whether a physical hardware kick pulse was actually sent.
   */
  async triggerDrawer(options: {
    reason: string;
    paymentMethod?: string;
    saleId?: string;
    isManual?: boolean;
    operatorName?: string;
    force?: boolean;
    pinOverride?: 0 | 1;
    skipHardwarePulse?: boolean;
  }): Promise<TriggerDrawerResult> {
    const isManual = Boolean(options.isManual);
    const force = Boolean(options.force);

    // If triggered automatically without force, check user preferences
    if (!isManual && !force) {
      if (!options.reason.startsWith('Validation Impression') && !this.settings.autoOpenOnSaleValidation) {
        return {
          opened: false,
          skipped: true,
          reason: 'Ouverture automatique désactivée dans les paramètres.',
          soundPlayed: false,
          hardwareKicked: false,
          hardwareDetails: { bluetooth: false, usb: false, serial: false },
          hardwareErrors: {},
        };
      }

      if (!this.shouldOpenForPaymentMethod(options.paymentMethod)) {
        return {
          opened: false,
          skipped: true,
          reason: `Ignoré : paiement ${options.paymentMethod || 'inconnu'} (seuls Espèces / Mixtes ouvrent le tiroir).`,
          soundPlayed: false,
          hardwareKicked: false,
          hardwareDetails: { bluetooth: false, usb: false, serial: false },
          hardwareErrors: {},
        };
      }
    }

    // Deduplicate rapid back-to-back auto kicks (sale validation -> print -> storage/postMessage)
    if (!isManual && this.isDuplicateKick(options.saleId)) {
      return {
        opened: false,
        skipped: true,
        reason: 'Impulsion déjà envoyée pour cette vente.',
        soundPlayed: false,
        hardwareKicked: false,
        hardwareDetails: { bluetooth: false, usb: false, serial: false },
        hardwareErrors: {},
      };
    }

    this.lastKickTimestamp = Date.now();
    this.lastKickSaleId = options.saleId || null;

    // 1. Play mechanical cash drawer sound
    let soundPlayed = false;
    if (this.settings.soundFeedback) {
      soundEffects.playCashDrawerSound();
      soundPlayed = true;
    }

    // 2. Dispatch hardware kick-out pulses (USB, Serial, Bluetooth) unless caller already embedded ESC p in ticket stream
    let hwDetails: HardwareKickDetails = { bluetooth: false, usb: false, serial: false };
    let hwErrors: HardwareKickErrors = {};
    if (!options.skipHardwarePulse) {
      const hwRes = await this.sendHardwareKick({ pin: options.pinOverride });
      hwDetails = hwRes.details;
      hwErrors = hwRes.errors;
    }
    const hardwareKicked = hwDetails.bluetooth || hwDetails.usb || hwDetails.serial || Boolean(options.skipHardwarePulse);

    const channels: string[] = [];
    if (hwDetails.usb) channels.push('USB');
    if (hwDetails.serial) channels.push('Port COM');
    if (hwDetails.bluetooth) channels.push('Bluetooth');
    if (options.skipHardwarePulse && !channels.length) channels.push('Bluetooth (intégré au ticket)');
    const hardwareSummary = channels.length > 0 ? channels.join(' + ') : 'Aucun périphérique relié';

    // 3. Log event for store manager security / audit trail
    this.addLog({
      reason: options.reason,
      paymentMethod: options.paymentMethod,
      saleId: options.saleId,
      isManual,
      operatorName: options.operatorName || 'Caissier',
      hardwareKicked,
      hardwareSummary,
    });

    // 4. Dispatch browser custom event for visual UI toast & animation
    if (typeof window !== 'undefined') {
      const event = new CustomEvent('bizpilot:cash-drawer-opened', {
        detail: {
          timestamp: Date.now(),
          reason: options.reason,
          paymentMethod: options.paymentMethod,
          saleId: options.saleId,
          isManual,
          operatorName: options.operatorName || 'Caissier',
          hardwareKicked,
          hardwareDetails: hwDetails,
          hardwareErrors: hwErrors,
          hardwareSummary,
        },
      });
      window.dispatchEvent(event);
    }

    return {
      opened: hardwareKicked,
      reason: options.reason,
      soundPlayed,
      hardwareKicked,
      hardwareDetails: hwDetails,
      hardwareErrors: hwErrors,
    };
  }
}

export const cashDrawerService = new CashDrawerManager();
