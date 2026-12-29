import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

interface IncomingChatMessage {
  role: 'user' | 'model';
  text: string;
}

interface StoreContextPayload {
  businessName?: string;
  currency?: string;
  cashierName?: string;
  productCount?: number;
  lowStockCount?: number;
  outOfStockCount?: number;
  todaySalesTotal?: number;
  todaySalesCount?: number;
  cartSummary?: string;
  topProducts?: Array<{
    name: string;
    sku?: string;
    price: number;
    stock: number;
    alertThreshold?: number;
  }>;
}

interface CatalogVoiceItem {
  id: string;
  name: string;
  sku?: string;
  salePrice: number;
  unit?: string;
  currentStock: number;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      "La clé API Gemini (GEMINI_API_KEY) n'est pas configurée sur le serveur. Veuillez l'ajouter dans le panneau Settings > Secrets."
    );
    (err as { statusCode?: number }).statusCode = 500;
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string; code?: string } {
  const anyErr = err as { status?: number; statusCode?: number; message?: string; code?: string };
  const rawMessage = anyErr?.message || 'Erreur inconnue lors de la communication avec Gemini.';
  const status = anyErr?.statusCode || anyErr?.status || 500;

  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID') || status === 403) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message:
        'Clé API Gemini invalide ou refusée. Veuillez vérifier votre clé dans le panneau Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message:
        'Quota Gemini temporairement atteint (429). Patientez quelques secondes ou vérifiez votre clé dans Settings > Secrets.',
    };
  }
  if (rawMessage.includes('NOT_FOUND') || status === 404) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: `Modèle Gemini introuvable : ${rawMessage}`,
    };
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: anyErr?.code,
    message: rawMessage,
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number; statusCode?: number })?.status ||
        (err as { statusCode?: number })?.statusCode || 500;
      const isTransient = status === 500 || status === 502 || status === 503 || status === 504;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function buildRoleSystemInstruction(roleId: string, ctx?: StoreContextPayload): string {
  const currency = ctx?.currency || 'FCFA';
  const bizName = ctx?.businessName || 'la boutique';
  const contextLines: string[] = [
    `Boutique active : ${bizName} (Devise : ${currency}).`,
  ];

  if (ctx?.cashierName) {
    contextLines.push(`Opérateur connecté : ${ctx.cashierName}.`);
  }
  if (typeof ctx?.productCount === 'number') {
    contextLines.push(
      `Catalogue : ${ctx.productCount} articles actifs (${ctx.lowStockCount ?? 0} stock faible, ${ctx.outOfStockCount ?? 0} en rupture).`
    );
  }
  if (typeof ctx?.todaySalesCount === 'number') {
    contextLines.push(
      `Ventes du jour : ${ctx.todaySalesCount} ticket(s) pour un total de ${(ctx.todaySalesTotal ?? 0).toLocaleString('fr-FR')} ${currency}.`
    );
  }
  if (ctx?.cartSummary) {
    contextLines.push(`Panier en cours : ${ctx.cartSummary}`);
  }
  if (Array.isArray(ctx?.topProducts) && ctx.topProducts.length > 0) {
    const sample = ctx.topProducts
      .slice(0, 20)
      .map(
        (p) =>
          `- ${p.name}${p.sku ? ` [${p.sku}]` : ''} : ${p.price} ${currency} (Stock: ${p.stock}${
            typeof p.alertThreshold === 'number' ? `, Seuil: ${p.alertThreshold}` : ''
          })`
      )
      .join('\n');
    contextLines.push(`Échantillon du catalogue actuel :\n${sample}`);
  }

  const contextBlock = contextLines.join('\n');

  switch (roleId) {
    case 'cashier_coach':
      return [
        "Tu es l'Assistant Caisse & Vente Vocale de BizPilot Burkina.",
        'Tu aides les caissiers à encaisser plus vite, utiliser la dictée vocale (ajout multi-articles, choix Orange Money / Moov / Wave / Espèces / Crédit / Avoir, rendu monnaie, validation et impression ticket thermique 80mm/58mm ou Bluetooth POS-80).',
        'Réponds toujours en français clair, direct et concis (maximum 150 mots sauf si un détail chiffré est demandé), avec des étapes pratiques.',
        '',
        contextBlock,
      ].join('\n');

    case 'stock_analyst':
      return [
        "Tu es le Conseiller Stock, Seuils & Réapprovisionnement de BizPilot Burkina.",
        "Tu analyses les niveaux de stock, les seuils d'alerte, les ruptures, les péremptions (DLC) et tu recommandes des quantités de commande priorisées et réalistes en FCFA pour les commerces burkinabè.",
        'Réponds en français structuré, précis et pragmatique sans inventer de chiffres absents du contexte.',
        '',
        contextBlock,
      ].join('\n');

    case 'business_strategist':
      return [
        "Tu es le Conseiller Commercial & Rentabilité de BizPilot Burkina.",
        'Tu aides le gérant ou propriétaire à analyser ses performances commerciales, marges, fidélité client, gestion des crédits clients et organisation de caisse.',
        'Appuie-toi uniquement sur les données fournies et précise clairement quand une donnée manque. Réponds en français professionnel et accessible.',
        '',
        contextBlock,
      ].join('\n');

    default:
      return [
        'Tu es BizPilot Assistant, un copilote commercial polyvalent pour les PME au Burkina Faso.',
        'Réponds toujours en français clair, précis et utile.',
        '',
        contextBlock,
      ].join('\n');
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    res.json({
      ok: true,
      hasGeminiKey: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
      hasQzCertificate: Boolean(readQzCertificate()),
      hasQzPrivateKey: Boolean(normalizePem(process.env.QZ_PRIVATE_KEY)),
    });
  });

  function normalizePem(value: string | undefined): string {
    if (!value) return '';
    let pem = value.trim();
    // Strip accidental surrounding quotes from secret manager UI
    if (
      (pem.startsWith('"') && pem.endsWith('"')) ||
      (pem.startsWith("'") && pem.endsWith("'"))
    ) {
      pem = pem.slice(1, -1).trim();
    }
    pem = pem.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();

    // If a PEM block was pasted on a single line with spaces instead of newlines, rebuild 64-char lines
    const singleLineMatch = pem.match(/^(-----BEGIN [A-Z0-9 ]+-----)\s+([\s\S]+?)\s+(-----END [A-Z0-9 ]+-----)$/);
    if (singleLineMatch) {
      const [, header, rawBody, footer] = singleLineMatch;
      const cleanBody = rawBody.replace(/\s+/g, '');
      const wrapped = cleanBody.match(/.{1,64}/g)?.join('\n') || cleanBody;
      return `${header}\n${wrapped}\n${footer}`;
    }
    return pem;
  }

  function readQzCertificate(): string {
    const isPublicCertOnly = (pem: string) =>
      pem.includes('-----BEGIN CERTIFICATE-----') && !/PRIVATE KEY/i.test(pem);

    const envCert = normalizePem(process.env.QZ_CERTIFICATE);
    if (envCert && isPublicCertOnly(envCert)) {
      return envCert;
    }
    const certPath = path.resolve(__dirname, 'public', 'digital-certificate.txt');
    try {
      if (fs.existsSync(certPath)) {
        const fileCert = fs.readFileSync(certPath, 'utf8').trim();
        if (isPublicCertOnly(fileCert)) {
          return fileCert;
        }
      }
    } catch {
      // ignore read errors and report missing certificate cleanly
    }
    return '';
  }

  function isSameOriginRequest(req: Request): boolean {
    // A custom header cannot be sent cross-origin without explicit CORS preflight headers, which this route does not grant.
    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith === 'BizPilot-QZ') {
      return true;
    }

    const origin = req.headers.origin;
    if (!origin) return true;

    const allowedHosts = new Set<string>();
    const forwardedHost = req.headers['x-forwarded-host'];
    if (forwardedHost) {
      const fh = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
      allowedHosts.add(String(fh).split(',')[0].trim().toLowerCase());
    }
    if (req.headers.host) {
      allowedHosts.add(String(req.headers.host).split(',')[0].trim().toLowerCase());
    }
    if (process.env.APP_URL) {
      try {
        allowedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
      } catch {
        // ignore invalid APP_URL
      }
    }

    try {
      const originHost = new URL(origin).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  // Public certificate for QZ Tray (served before Vite/SPA fallback so missing file never returns index.html)
  app.get('/digital-certificate.txt', (_req: Request, res: Response) => {
    const cert = readQzCertificate();
    if (!cert) {
      res
        .status(404)
        .type('text/plain; charset=utf-8')
        .send(
          'Certificat QZ Tray introuvable. Placez public/digital-certificate.txt ou définissez QZ_CERTIFICATE dans Settings > Secrets.'
        );
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.type('text/plain; charset=utf-8').send(cert);
  });

  // Server-side SHA-512 RSA signing endpoint for QZ Tray
  app.post('/api/sign', (req: Request, res: Response) => {
    if (!isSameOriginRequest(req)) {
      res.status(403).type('text/plain; charset=utf-8').send('Origine non autorisée.');
      return;
    }

    const privateKeyPem = normalizePem(process.env.QZ_PRIVATE_KEY);
    if (!privateKeyPem) {
      res
        .status(503)
        .type('text/plain; charset=utf-8')
        .send(
          'Clé privée QZ Tray manquante sur le serveur. Ajoutez QZ_PRIVATE_KEY dans Settings > Secrets pour signer les requêtes QZ Tray.'
        );
      return;
    }

    const body = req.body as { toSign?: unknown; request?: unknown } | undefined;
    const payload =
      typeof body?.toSign === 'string'
        ? body.toSign
        : typeof body?.request === 'string'
        ? body.request
        : '';

    if (!payload) {
      res.status(400).type('text/plain; charset=utf-8').send('Données à signer manquantes.');
      return;
    }

    if (payload.length > 16384) {
      res.status(413).type('text/plain; charset=utf-8').send('Données à signer trop volumineuses.');
      return;
    }

    if (/BEGIN CERTIFICATE/i.test(privateKeyPem) && !/PRIVATE KEY/i.test(privateKeyPem)) {
      res
        .status(500)
        .type('text/plain; charset=utf-8')
        .send('QZ_PRIVATE_KEY contient un certificat public au lieu d’une clé privée. Placez le certificat dans QZ_CERTIFICATE (ou public/digital-certificate.txt) et la clé privée dans QZ_PRIVATE_KEY.');
      return;
    }

    if (/ENCRYPTED PRIVATE KEY/i.test(privateKeyPem)) {
      res
        .status(500)
        .type('text/plain; charset=utf-8')
        .send('QZ_PRIVATE_KEY est chiffrée par mot de passe. Utilisez une clé privée RSA PEM non chiffrée.');
      return;
    }

    if (!/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(privateKeyPem)) {
      res
        .status(500)
        .type('text/plain; charset=utf-8')
        .send('Format PEM invalide dans QZ_PRIVATE_KEY : la ligne « -----BEGIN PRIVATE KEY----- » est absente.');
      return;
    }

    try {
      const keyObj = crypto.createPrivateKey({ key: privateKeyPem, format: 'pem' });
      const signer = crypto.createSign('SHA512');
      signer.update(payload);
      signer.end();
      const signature = signer.sign(keyObj, 'base64');
      res.setHeader('Cache-Control', 'no-store');
      res.type('text/plain; charset=utf-8').send(signature);
    } catch {
      res
        .status(500)
        .type('text/plain; charset=utf-8')
        .send('Échec de la signature SHA-512. Vérifiez que QZ_PRIVATE_KEY contient une clé privée RSA PEM complète et valide dans Settings > Secrets.');
    }
  });

  // Multi-turn Gemini chat endpoint
  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    try {
      const {
        messages,
        roleId = 'cashier_coach',
        modelMode = 'general',
        storeContext,
      } = req.body as {
        messages?: IncomingChatMessage[];
        roleId?: string;
        modelMode?: 'fast' | 'general' | 'deep';
        storeContext?: StoreContextPayload;
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'Le fil de conversation ne peut pas être vide.' });
        return;
      }

      const lastMessage = messages[messages.length - 1];
      if (!lastMessage || lastMessage.role !== 'user' || !lastMessage.text?.trim()) {
        res.status(400).json({ error: 'Le dernier message doit être une question utilisateur non vide.' });
        return;
      }

      const ai = getGeminiClient();
      const systemInstruction = buildRoleSystemInstruction(roleId, storeContext);

      let model = 'gemini-4-hydrogen';
      let thinkingLevel: ThinkingLevel = ThinkingLevel.HIGH;

      if (modelMode === 'fast') {
        model = 'gemini-3.1-flash-lite';
        thinkingLevel = ThinkingLevel.MINIMAL;
      } else if (modelMode === 'deep') {
        model = 'gemini-4-hydrogen';
        thinkingLevel = ThinkingLevel.XHIGH;
      } else {
        model = 'gemini-4-hydrogen';
        thinkingLevel = ThinkingLevel.HIGH;
      }

      const history = messages
        .slice(0, -1)
        .filter((m) => m.text && m.text.trim())
        .map((m) => ({
          role: m.role,
          parts: [{ text: m.text.trim() }],
        }));

      const response = await withRetry(async () => {
        const chat = ai.chats.create({
          model,
          history,
          config: {
            systemInstruction,
            thinkingConfig: {
              thinkingLevel,
            },
          },
        });

        return chat.sendMessage({
          message: lastMessage.text.trim(),
        });
      });

      const replyText = (response.text || '').trim();
      if (!replyText) {
        res.status(502).json({ error: "Gemini n'a retourné aucune réponse exploitable." });
        return;
      }

      res.json({
        reply: replyText,
        modelUsed: model,
        thinkingLevel,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      console.error('[API /api/gemini/chat] Error:', formatted);
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
      });
    }
  });

  // Fast structured voice POS command parser using gemini-3.1-flash-lite
  app.post('/api/gemini/voice-pos', async (req: Request, res: Response) => {
    try {
      const { transcript, catalog, hasCartItems } = req.body as {
        transcript?: string;
        catalog?: CatalogVoiceItem[];
        hasCartItems?: boolean;
      };

      if (!transcript || !transcript.trim()) {
        res.status(400).json({ error: 'Transcription vocale vide.' });
        return;
      }

      const safeCatalog = Array.isArray(catalog) ? catalog.slice(0, 120) : [];
      const ai = getGeminiClient();

      const catalogText = safeCatalog
        .map(
          (p) =>
            `id="${p.id}" | nom="${p.name}" | sku="${p.sku || ''}" | prix=${p.salePrice} | stock=${p.currentStock}`
        )
        .join('\n');

      const prompt = [
        `Commande vocale du caissier : "${transcript.trim()}"`,
        `Panier déjà rempli : ${hasCartItems ? 'OUI' : 'NON'}`,
        '',
        'Catalogue disponible :',
        catalogText || '(aucun produit)',
        '',
        'Analyse la phrase en français et extrais la liste ordonnée des actions caisse POS.',
        'Règles :',
        '- Pour ajouter un article, choisis uniquement un productId exact présent dans le catalogue.',
        '- Tu peux extraire plusieurs ajouts dans une même phrase (ex: "2 savons et 1 parfum puis encaisser en orange money et imprimer").',
        '- Si le caissier veut payer/encaisser/valider :',
        '  * Utilise validate_and_print s\'il demande explicitement de valider ET d\'imprimer (ex: "valider et imprimer", "encaisser et imprimer", "imprimer le ticket").',
        '  * Utilise validate_no_print s\'il demande de valider SANS imprimer (ex: "valider sans imprimer", "encaisser sans ticket").',
        '  * Utilise checkout s\'il veut simplement ouvrir l\'écran d\'encaissement / choisir le paiement sans validation immédiate.',
        '  * Utilise print_receipt s\'il demande uniquement d\'imprimer le dernier ticket.',
        '- Extrais paymentMethod parmi cash | orange_money | moov_money | wave_coris | credit | avoir si mentionné.',
        '- Extrais receivedAmount si le client donne un billet (ex: "avec 5000", "reçu 10000").',
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: prompt,
          config: {
            systemInstruction:
              "Tu es un analyseur ultra-rapide de commandes vocales de caisse POS en français. Retourne strictement du JSON conforme au schéma.",
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                actions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: {
                        type: Type.STRING,
                        description:
                          'Un de : add_product, remove_product, clear_cart, checkout, validate_and_print, validate_no_print, print_receipt, unknown',
                      },
                      productId: {
                        type: Type.STRING,
                        description: 'ID exact du produit du catalogue si add_product ou remove_product',
                      },
                      quantity: {
                        type: Type.INTEGER,
                        description: 'Quantité demandée (défaut 1)',
                      },
                      paymentMethod: {
                        type: Type.STRING,
                        description:
                          'Un de : cash, orange_money, moov_money, wave_coris, credit, avoir',
                      },
                      receivedAmount: {
                        type: Type.NUMBER,
                        description: 'Montant remis en espèces si précisé',
                      },
                    },
                    required: ['type'],
                  },
                },
                spokenConfirmation: {
                  type: Type.STRING,
                  description: 'Courte phrase de confirmation en français pour synthèse vocale',
                },
              },
              required: ['actions', 'spokenConfirmation'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text || '{}').trim() || '{}');
      res.json({
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
        spokenConfirmation:
          typeof parsed.spokenConfirmation === 'string'
            ? parsed.spokenConfirmation
            : 'Commande analysée.',
        modelUsed: 'gemini-3.1-flash-lite',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      console.error('[API /api/gemini/voice-pos] Error:', formatted);
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BizPilot Burkina server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
