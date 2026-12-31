import qz from 'qz-tray';
import { Avoir, Business, Sale } from '../types';
import { EscPosEncoder } from './blePrinter';
import { cashDrawerService } from './cashDrawerService';
import { generateAvoirHtml, generateReceiptHtml } from './receiptPrinter';

export type QzPrintMode = 'pixel_html' | 'raw_escpos';

export interface QzTraySettings {
  enabled: boolean;
  printerName: string;
  paperWidth: '80mm' | '58mm';
  printMode: QzPrintMode;
  kickDrawerOnPrint: boolean;
  fallbackToBrowser: boolean;
  copies: number;
}

export interface QzPrintResult {
  success: boolean;
  printerName?: string;
  drawerKicked?: boolean;
  drawerError?: string;
  error?: string;
}

const QZ_SETTINGS_KEY = 'bizpilot_qz_tray_settings';

const DEFAULT_QZ_SETTINGS: QzTraySettings = {
  enabled: false,
  printerName: '',
  paperWidth: '80mm',
  printMode: 'pixel_html',
  kickDrawerOnPrint: false,
  fallbackToBrowser: true,
  copies: 1,
};

function withTimeout<T>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(errorMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function formatQzError(err: unknown, fallback: string): string {
  const raw = String((err as any)?.message || err || '').trim();
  if (
    /connection\s+blocked/i.test(raw) ||
    /blocked\s+by\s+client/i.test(raw)
  ) {
    return 'Connexion bloquée (« Connection blocked by client »). 1) Clic droit sur l’icône QZ Tray → Advanced → Site Manager → onglet Blocked, supprimez l’entrée bloquée puis redémarrez QZ Tray. 2) Dans le navigateur (icône à gauche de l’URL), autorisez l’accès au réseau local / appareils locaux et désactivez tout bloqueur de pub pour ce site. 3) Si vous êtes dans l’aperçu intégré, ouvrez l’application dans un nouvel onglet direct.';
  }
  if (/request\s+blocked/i.test(raw) || /blocked\s+by\s+user/i.test(raw) || /untrusted|unauthorized|forbidden/i.test(raw)) {
    return 'Demande bloquée par QZ Tray (« Request blocked »). Faites clic droit sur l’icône QZ Tray près de l’horloge → Advanced → Site Manager → onglet Blocked, supprimez l’entrée bloquée (ou le site), relancez le navigateur, puis cliquez sur « Allow » lors de la prochaine demande.';
  }
  if (/unable to establish connection/i.test(raw) || /closed|refused|network/i.test(raw)) {
    return 'QZ Tray ne répond pas sur cet ordinateur. Installez et lancez QZ Tray (icône près de l’horloge), puis réessayez.';
  }
  return raw || fallback;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function getPaymentLabel(method: string): string {
  switch (method) {
    case 'cash':
      return 'Especes (Cash)';
    case 'orange_money':
      return 'Orange Money (OM)';
    case 'moov_money':
      return 'Moov Money';
    case 'wave_coris':
      return 'Wave / Coris Money';
    case 'credit':
      return 'Vente a Credit';
    case 'split':
      return 'Paiement Mixte';
    default:
      return method;
  }
}

function stripInteractiveMarkupForSilentHtml(html: string): string {
  return html
    .replace(/<div class="screen-actions"[\s\S]*?<\/div>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
}

function buildEscPosReceiptBytes(
  sale: Sale,
  business: Business,
  paperWidth: '80mm' | '58mm',
  embedDrawerKick: boolean
): Uint8Array {
  const lineWidth = paperWidth === '58mm' ? 32 : 42;
  const drawerSettings = cashDrawerService.getSettings();
  const encoder = new EscPosEncoder();

  encoder.initialize();
  if (embedDrawerKick) {
    encoder.openDrawer(
      drawerSettings.pinNumber,
      cashDrawerService.getPulseTicks(),
      drawerSettings.pulseMode
    );
  }

  encoder
    .doubleStrike(true)
    .align('center')
    .bold(true)
    .textSize(paperWidth === '58mm' ? 1 : 2, paperWidth === '58mm' ? 1 : 2)
    .textLine(business.name.toUpperCase())
    .textSize(1, 1)
    .bold(true);

  if (business.city) encoder.textLine(business.city);
  if (business.phone) encoder.textLine(`Tel : ${business.phone}`);
  if (business.ifu) encoder.textLine(`IFU : ${business.ifu}`);

  if (sale.status === 'cancelled') {
    encoder
      .divider('=', lineWidth)
      .align('center')
      .bold(true)
      .textLine('*** TICKET ANNULE ***')
      .textLine(`Motif : ${(sale.cancellationReason || '').slice(0, lineWidth - 8)}`)
      .divider('=', lineWidth);
  }

  const dateStr = new Date(sale.createdAt).toLocaleDateString('fr-FR');
  const timeStr = new Date(sale.createdAt).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  encoder
    .divider('-', lineWidth)
    .align('left')
    .bold(true)
    .textLine(`Ticket N : ${sale.receiptNumber}`)
    .textLine(`Date : ${dateStr} ${timeStr}`)
    .textLine(`Caissier : ${sale.sellerName}`);

  if (sale.customerName && sale.customerName !== 'Client Comptoir') {
    encoder.textLine(`Client : ${sale.customerName}`);
  }

  encoder
    .divider('=', lineWidth)
    .bold(true)
    .row('ARTICLE', `TOTAL (${business.currency})`, lineWidth)
    .divider('-', lineWidth);

  for (const item of sale.items) {
    const left = `${item.quantity}x ${item.productName}`.slice(0, lineWidth - 14);
    const right = `${item.subtotal.toLocaleString('fr-FR')} ${business.currency}`;
    encoder.bold(true).row(left, right, lineWidth);
  }

  encoder.divider('-', lineWidth);

  if (sale.discount > 0) {
    encoder
      .bold(true)
      .row('Sous-total :', `${sale.subtotal.toLocaleString('fr-FR')} ${business.currency}`, lineWidth)
      .row('Remise :', `-${sale.discount.toLocaleString('fr-FR')} ${business.currency}`, lineWidth)
      .divider('-', lineWidth);
  }

  if (paperWidth === '58mm') {
    encoder
      .bold(true)
      .row('TOTAL ACHATS :', `${sale.total.toLocaleString('fr-FR')} ${business.currency}`, lineWidth);
  } else {
    encoder
      .bold(true)
      .textSize(2, 2)
      .row('TOTAL :', `${sale.total.toLocaleString('fr-FR')} ${business.currency}`, Math.floor(lineWidth / 2))
      .textSize(1, 1);
  }

  encoder
    .bold(true)
    .row('Reglement :', getPaymentLabel(sale.paymentMethod), lineWidth);

  if ((sale.amountTendered !== undefined && sale.amountTendered > 0) || sale.paymentMethod === 'cash') {
    const tender =
      sale.amountTendered !== undefined && sale.amountTendered > 0
        ? sale.amountTendered
        : sale.total;
    const change = sale.changeReturned !== undefined ? sale.changeReturned : 0;
    encoder
      .divider('-', lineWidth)
      .bold(true)
      .row('Montant Remis :', `${tender.toLocaleString('fr-FR')} ${business.currency}`, lineWidth)
      .row('Monnaie :', `${change.toLocaleString('fr-FR')} ${business.currency}`, lineWidth);
  }

  if (sale.avoirGeneratedNumero) {
    encoder
      .bold(true)
      .row(
        'Avoir emis :',
        `#${sale.avoirGeneratedNumero} (${(sale.avoirGeneratedAmount || 0).toLocaleString('fr-FR')})`,
        lineWidth
      );
  }

  encoder
    .divider('=', lineWidth)
    .align('center')
    .textLine(business.receiptFooter || 'Merci pour votre achat !')
    .cut();

  return encoder.encode();
}

function buildTestHtml(business: Business, printerName: string, paperWidth: '80mm' | '58mm'): string {
  const is58mm = paperWidth === '58mm';
  const safeLogo =
    business.logoUrl &&
    (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(business.logoUrl) ||
      /^https?:\/\//i.test(business.logoUrl));
  const safeName = String(business.name || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const safePrinter = String(printerName || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${paperWidth} auto; margin: 0; }
    body {
      width: ${paperWidth};
      margin: 0 auto;
      padding: 8px 10px 18px 10px;
      font-family: Arial, sans-serif;
      color: #000;
      text-align: center;
      font-size: ${is58mm ? '11px' : '12px'};
    }
    .logo { max-width: ${is58mm ? '36mm' : '48mm'}; max-height: 20mm; object-fit: contain; margin: 0 auto 4px auto; display: block; filter: grayscale(100%) contrast(1.15); }
    .line { border-top: 1.5px dashed #000; margin: 8px 0; }
  </style>
</head>
<body>
  ${safeLogo ? `<img class="logo" src="${business.logoUrl}" alt="${safeName}" />` : ''}
  <div style="font-size:${is58mm ? '15px' : '17px'};font-weight:900;">${safeName.toUpperCase()}</div>
  <div class="line"></div>
  <div style="font-weight:900;font-size:13px;">TEST IMPRESSION SILENCIEUSE</div>
  <div style="margin-top:4px;">QZ Tray opérationnel (sans boîte d'impression)</div>
  <div class="line"></div>
  <div style="font-size:11px;text-align:left;">
    <div><strong>Imprimante :</strong> ${safePrinter}</div>
    <div><strong>Format :</strong> ${paperWidth}</div>
    <div><strong>Date :</strong> ${new Date().toLocaleString('fr-FR')}</div>
  </div>
  <div class="line"></div>
  <div style="font-weight:700;">Impression prête pour la caisse.</div>
</body>
</html>`;
}

export interface QzDiagnosticResult {
  origin: string;
  certOk: boolean;
  certStatus: number | string;
  certMessage: string;
  signOk: boolean;
  signStatus: number | string;
  signMessage: string;
  qzConnected: boolean;
}

class QzTrayService {
  private settings: QzTraySettings;
  private connectPromise: Promise<void> | null = null;
  private lastSignError: string | null = null;
  private listeners = new Set<(connected: boolean) => void>();

  constructor() {
    this.settings = this.loadSettings();
    this.configureSecurity();
    if (typeof window !== 'undefined' && qz?.websocket?.setClosedCallbacks) {
      qz.websocket.setClosedCallbacks(() => {
        this.connectPromise = null;
        this.notifyListeners(false);
      });
    }
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private resolveError(err: unknown, fallback: string): string {
    const raw = String((err as any)?.message || err || '').trim();
    if (/failed to sign request/i.test(raw)) {
      if (this.lastSignError) {
        return `Échec de la signature serveur QZ Tray : ${this.lastSignError}`;
      }
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      return `Échec de la signature QZ Tray (« Failed to sign request » — origine : ${origin}, connecté : ${this.isConnected() ? 'oui' : 'non'}). Cliquez sur « Diagnostiquer signature » ou rechargez la page avec Ctrl+Shift+R.`;
    }
    return formatQzError(err, fallback);
  }

  private configureSecurity() {
    if (typeof window === 'undefined') return;
    try {
      qz.security.setCertificatePromise(
        (resolve, reject) => {
          this.fetchWithTimeout(
            '/digital-certificate.txt',
            { cache: 'no-store', credentials: 'same-origin' },
            10000
          )
            .then(async (res) => {
              const text = (await res.text()).trim();
              if (!res.ok) {
                throw new Error(
                  text || 'Certificat QZ Tray (/digital-certificate.txt) introuvable sur le serveur.'
                );
              }
              if (!text.includes('-----BEGIN CERTIFICATE-----')) {
                throw new Error(
                  'Le fichier /digital-certificate.txt ne contient pas un certificat X.509 PEM valide.'
                );
              }
              resolve(text);
            })
            .catch((err: any) => {
              reject(
                new Error(
                  err?.name === 'AbortError'
                    ? 'Délai dépassé lors du chargement de /digital-certificate.txt.'
                    : err?.message || 'Impossible de charger /digital-certificate.txt.'
                )
              );
            });
        },
        { rejectOnFailure: true }
      );

      qz.security.setSignatureAlgorithm?.('SHA512');

      qz.security.setSignaturePromise((toSign) => (resolve, reject) => {
        this.lastSignError = null;
        this.fetchWithTimeout(
          '/api/sign',
          {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'BizPilot-QZ',
            },
            cache: 'no-store',
            body: JSON.stringify({ toSign }),
          },
          10000
        )
          .then(async (res) => {
            const text = (await res.text()).trim();
            if (!res.ok) {
              throw new Error(text || `HTTP ${res.status} lors de la signature serveur (/api/sign).`);
            }
            if (!text) {
              throw new Error('Réponse de signature vide retournée par /api/sign.');
            }
            if (!/^[A-Za-z0-9+/=]+$/.test(text.replace(/\s+/g, ''))) {
              throw new Error(
                'La route /api/sign n’a pas renvoyé une signature base64 valide (HTML reçu ? Vérifiez que vous utilisez bien la dernière version).'
              );
            }
            resolve(text.replace(/\s+/g, ''));
          })
          .catch((err: any) => {
            const msg =
              err?.name === 'AbortError'
                ? 'Délai dépassé lors de la signature via /api/sign.'
                : err?.message || 'Impossible de signer la requête QZ Tray via /api/sign.';
            this.lastSignError = msg;
            reject(new Error(msg));
          });
      });
    } catch (err) {
      console.warn('QZ Tray security init notice:', err);
    }
  }

  async runDiagnostics(): Promise<QzDiagnosticResult> {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'unknown';
    let certOk = false;
    let certStatus: number | string = 'err';
    let certMessage = '';
    try {
      const res = await this.fetchWithTimeout(
        '/digital-certificate.txt',
        { cache: 'no-store', credentials: 'same-origin' },
        10000
      );
      certStatus = res.status;
      const text = (await res.text()).trim();
      if (!res.ok) {
        certMessage = text.slice(0, 140) || `HTTP ${res.status}`;
      } else if (!text.includes('-----BEGIN CERTIFICATE-----')) {
        certMessage = 'Contenu non PEM reçu (HTML ou mauvais fichier).';
      } else {
        certOk = true;
        certMessage = 'Certificat PEM valide chargé.';
      }
    } catch (err: any) {
      certMessage = err?.message || 'Erreur réseau';
    }

    let signOk = false;
    let signStatus: number | string = 'err';
    let signMessage = '';
    try {
      const res = await this.fetchWithTimeout(
        '/api/sign',
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'BizPilot-QZ',
          },
          cache: 'no-store',
          body: JSON.stringify({ toSign: 'diagnostic-check' }),
        },
        10000
      );
      signStatus = res.status;
      const text = (await res.text()).trim();
      if (!res.ok) {
        signMessage = text.slice(0, 180) || `HTTP ${res.status}`;
      } else if (!text || !/^[A-Za-z0-9+/=]+$/.test(text.replace(/\s+/g, ''))) {
        signMessage = 'Réponse non base64 reçue (HTML ?).';
      } else {
        signOk = true;
        signMessage = `Signature SHA-512 base64 valide (${text.length} car.).`;
      }
    } catch (err: any) {
      signMessage = err?.message || 'Erreur réseau';
    }

    return {
      origin,
      certOk,
      certStatus,
      certMessage,
      signOk,
      signStatus,
      signMessage,
      qzConnected: this.isConnected(),
    };
  }

  private notifyListeners(connected: boolean) {
    this.listeners.forEach((cb) => {
      try {
        cb(connected);
      } catch {}
    });
  }

  subscribe(cb: (connected: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private loadSettings(): QzTraySettings {
    if (typeof window === 'undefined') return { ...DEFAULT_QZ_SETTINGS };
    try {
      const raw = localStorage.getItem(QZ_SETTINGS_KEY);
      if (raw) {
        return { ...DEFAULT_QZ_SETTINGS, ...JSON.parse(raw) };
      }
    } catch {}
    return { ...DEFAULT_QZ_SETTINGS };
  }

  getSettings(): QzTraySettings {
    return { ...this.settings };
  }

  saveSettings(updates: Partial<QzTraySettings>): QzTraySettings {
    this.settings = { ...this.settings, ...updates };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(QZ_SETTINGS_KEY, JSON.stringify(this.settings));
      } catch {}
    }
    return { ...this.settings };
  }

  isConnected(): boolean {
    try {
      return Boolean(qz?.websocket?.isActive());
    } catch {
      return false;
    }
  }

  async connect(): Promise<void> {
    this.configureSecurity();
    if (this.isConnected()) return;
    if (this.connectPromise) return this.connectPromise;

    const attempt = (async () => {
      try {
        this.configureSecurity();
        await withTimeout(
          qz.websocket.connect({
            host: 'localhost',
            retries: 0,
            delay: 0,
          }),
          60000,
          'Connexion à QZ Tray trop longue (délai 60 s dépassé). Vérifiez que QZ Tray est bien lancé près de l’horloge et qu’aucune fenêtre d’autorisation n’est cachée.'
        );
        this.notifyListeners(true);
      } catch (err: any) {
        this.notifyListeners(false);
        // Clean up any stuck CONNECTING socket so future attempts start fresh
        try {
          withTimeout(qz.websocket.disconnect(), 1000, 'disconnect timeout').catch(() => {});
        } catch {}
        throw new Error(this.resolveError(err, 'Impossible de se connecter à QZ Tray.'));
      } finally {
        this.connectPromise = null;
      }
    })();

    this.connectPromise = attempt;
    return attempt;
  }

  async disconnect(): Promise<void> {
    this.connectPromise = null;
    try {
      if (this.isConnected()) {
        await withTimeout(qz.websocket.disconnect(), 2000, 'Déconnexion QZ Tray expirée.');
      }
    } catch {
      // ignore disconnect errors
    } finally {
      this.notifyListeners(false);
    }
  }

  async listPrinters(): Promise<string[]> {
    await this.connect();
    try {
      const res = await withTimeout(
        qz.printers.find(),
        6000,
        'Délai dépassé lors de la recherche des imprimantes dans QZ Tray. Vérifiez si une fenêtre d’autorisation QZ Tray attend votre validation.'
      );
      return Array.isArray(res) ? res : res ? [res] : [];
    } catch (err) {
      throw new Error(this.resolveError(err, 'Impossible de lister les imprimantes via QZ Tray.'));
    }
  }

  async findDefaultPrinter(): Promise<string | null> {
    await this.connect();
    try {
      const name = await withTimeout(
        qz.printers.getDefault(),
        5000,
        'Délai dépassé lors de la lecture de l’imprimante par défaut.'
      );
      return name || null;
    } catch {
      const list = await this.listPrinters();
      return list[0] || null;
    }
  }

  private async resolvePrinterName(overrideName?: string): Promise<string> {
    const candidate = (overrideName || this.settings.printerName || '').trim();
    if (candidate) return candidate;
    const def = await this.findDefaultPrinter();
    if (!def) {
      throw new Error('Aucune imprimante détectée par QZ Tray sur cet ordinateur.');
    }
    return def;
  }

  async kickDrawer(printerName?: string): Promise<void> {
    await this.connect();
    const targetPrinter = await this.resolvePrinterName(printerName);
    const drawerSettings = cashDrawerService.getSettings();
    const encoder = new EscPosEncoder();
    encoder.initialize();
    encoder.openDrawer(
      drawerSettings.pinNumber,
      cashDrawerService.getPulseTicks(),
      drawerSettings.pulseMode
    );
    const base64 = uint8ToBase64(encoder.encode());
    const config = qz.configs.create(targetPrinter);
    try {
      await withTimeout(
        qz.print(config, [
          {
            type: 'raw',
            format: 'command',
            flavor: 'base64',
            data: base64,
          },
        ]),
        5000,
        'Délai dépassé lors de l’envoi du signal d’ouverture tiroir via QZ Tray.'
      );
    } catch (err) {
      throw new Error(this.resolveError(err, 'Échec de l’ouverture du tiroir via QZ Tray.'));
    }
  }

  async printReceipt(
    sale: Sale,
    business: Business,
    options?: { kickDrawer?: boolean; printerName?: string }
  ): Promise<QzPrintResult> {
    try {
      await this.connect();
      const targetPrinter = await this.resolvePrinterName(options?.printerName);
      const { paperWidth, printMode, copies, kickDrawerOnPrint } = this.settings;
      const shouldKick = Boolean(options?.kickDrawer ?? kickDrawerOnPrint);
      let drawerKicked = false;
      let drawerError: string | undefined;

      if (printMode === 'raw_escpos') {
        const rawBytes = buildEscPosReceiptBytes(sale, business, paperWidth, shouldKick);
        const config = qz.configs.create(targetPrinter, { copies: Math.max(1, copies || 1) });
        await withTimeout(
          qz.print(config, [
            {
              type: 'raw',
              format: 'command',
              flavor: 'base64',
              data: uint8ToBase64(rawBytes),
            },
          ]),
          15000,
          'Délai dépassé : QZ Tray ne répond pas. Vérifiez qu’une fenêtre d’autorisation n’est pas cachée derrière le navigateur et que l’imprimante est allumée.'
        );
        drawerKicked = shouldKick;
      } else {
        const html = stripInteractiveMarkupForSilentHtml(
          generateReceiptHtml(sale, business, { paperWidth, kickDrawer: false })
        );
        const widthMm = paperWidth === '58mm' ? 58 : 80;
        const config = qz.configs.create(targetPrinter, {
          copies: Math.max(1, copies || 1),
          size: { width: widthMm, height: null },
          units: 'mm',
          margins: 0,
          scaleContent: true,
        });
        await withTimeout(
          qz.print(config, [
            {
              type: 'pixel',
              format: 'html',
              flavor: 'plain',
              data: html,
            },
          ]),
          15000,
          'Délai dépassé : QZ Tray n’a pas terminé l’impression HTML (vérifiez la fenêtre d’autorisation QZ Tray ou essayez le mode « ESC/POS brut »).'
        );

        // Trigger drawer kick AFTER printing so a slow/incompatible drawer pulse never blocks the receipt
        if (shouldKick) {
          try {
            await this.kickDrawer(targetPrinter);
            drawerKicked = true;
          } catch (dErr: any) {
            drawerError = dErr?.message || String(dErr);
          }
        }
      }

      return {
        success: true,
        printerName: targetPrinter,
        drawerKicked,
        drawerError,
      };
    } catch (err: any) {
      return {
        success: false,
        error: this.resolveError(err, 'Erreur lors de l’impression via QZ Tray.'),
      };
    }
  }

  async printAvoir(avoir: Avoir, business: Business): Promise<QzPrintResult> {
    try {
      await this.connect();
      const targetPrinter = await this.resolvePrinterName();
      const { paperWidth, copies } = this.settings;
      const html = stripInteractiveMarkupForSilentHtml(
        generateAvoirHtml(avoir, business, { paperWidth, kickDrawer: false })
      );
      const widthMm = paperWidth === '58mm' ? 58 : 80;
      const config = qz.configs.create(targetPrinter, {
        copies: Math.max(1, copies || 1),
        size: { width: widthMm, height: null },
        units: 'mm',
        margins: 0,
        scaleContent: true,
      });
      await withTimeout(
        qz.print(config, [
          {
            type: 'pixel',
            format: 'html',
            flavor: 'plain',
            data: html,
          },
        ]),
        15000,
        'Délai dépassé : QZ Tray n’a pas terminé l’impression de l’avoir.'
      );
      return { success: true, printerName: targetPrinter };
    } catch (err: any) {
      return {
        success: false,
        error: this.resolveError(err, 'Erreur lors de l’impression de l’avoir via QZ Tray.'),
      };
    }
  }

  async printTestPage(business: Business): Promise<QzPrintResult> {
    try {
      await this.connect();
      const targetPrinter = await this.resolvePrinterName();
      const { paperWidth, printMode } = this.settings;

      if (printMode === 'raw_escpos') {
        const encoder = new EscPosEncoder()
          .initialize()
          .align('center')
          .bold(true)
          .textLine(business.name.toUpperCase())
          .divider('-', paperWidth === '58mm' ? 32 : 42)
          .textLine('TEST IMPRESSION SILENCIEUSE')
          .textLine('QZ Tray operationnel')
          .textLine(`Imprimante : ${targetPrinter}`)
          .textLine(`Date : ${new Date().toLocaleString('fr-FR')}`)
          .cut();

        const config = qz.configs.create(targetPrinter);
        await withTimeout(
          qz.print(config, [
            {
              type: 'raw',
              format: 'command',
              flavor: 'base64',
              data: uint8ToBase64(encoder.encode()),
            },
          ]),
          15000,
          'Délai dépassé lors du test ESC/POS QZ Tray. Vérifiez si une fenêtre d’autorisation QZ Tray est ouverte derrière le navigateur.'
        );
      } else {
        const widthMm = paperWidth === '58mm' ? 58 : 80;
        const config = qz.configs.create(targetPrinter, {
          size: { width: widthMm, height: null },
          units: 'mm',
          margins: 0,
          scaleContent: true,
        });
        await withTimeout(
          qz.print(config, [
            {
              type: 'pixel',
              format: 'html',
              flavor: 'plain',
              data: buildTestHtml(business, targetPrinter, paperWidth),
            },
          ]),
          15000,
          'Délai dépassé lors du test HTML QZ Tray. Vérifiez la fenêtre d’autorisation QZ Tray ou passez en mode « ESC/POS brut ».'
        );
      }

      return { success: true, printerName: targetPrinter };
    } catch (err: any) {
      return {
        success: false,
        error: this.resolveError(err, 'Échec du test QZ Tray.'),
      };
    }
  }
}

export const qzTrayService = new QzTrayService();
