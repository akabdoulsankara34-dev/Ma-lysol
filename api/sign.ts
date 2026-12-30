import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  send?: (body: string) => void;
}

function sendText(res: VercelLikeResponse, statusCode: number, body: string) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.send === 'function') {
    res.send(body);
    return;
  }
  res.end(body);
}

function normalizePem(value: string | undefined): string {
  if (!value) return '';
  let pem = value.trim();
  if (
    (pem.startsWith('"') && pem.endsWith('"')) ||
    (pem.startsWith("'") && pem.endsWith("'"))
  ) {
    pem = pem.slice(1, -1).trim();
  }
  pem = pem.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();

  const singleLineMatch = pem.match(
    /^(-----BEGIN [A-Z0-9 ]+-----)\s+([\s\S]+?)\s+(-----END [A-Z0-9 ]+-----)$/
  );
  if (singleLineMatch) {
    const [, header, rawBody, footer] = singleLineMatch;
    const cleanBody = rawBody.replace(/\s+/g, '');
    const wrapped = cleanBody.match(/.{1,64}/g)?.join('\n') || cleanBody;
    return `${header}\n${wrapped}\n${footer}`;
  }
  return pem;
}

function isSameOriginRequest(req: IncomingMessage): boolean {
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
  if (process.env.VERCEL_URL) {
    allowedHosts.add(process.env.VERCEL_URL.trim().toLowerCase());
  }

  try {
    const originHost = new URL(origin).host.toLowerCase();
    return allowedHosts.has(originHost);
  } catch {
    return false;
  }
}

async function readJsonBody(req: VercelLikeRequest): Promise<{ toSign?: unknown; request?: unknown } | null> {
  if (req.body && typeof req.body === 'object') {
    return req.body as { toSign?: unknown; request?: unknown };
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as { toSign?: unknown; request?: unknown };
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 32768) {
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? (JSON.parse(raw) as { toSign?: unknown; request?: unknown }) : {});
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendText(res, 405, 'Méthode non autorisée. Utilisez POST.');
    return;
  }

  if (!isSameOriginRequest(req)) {
    sendText(res, 403, 'Origine non autorisée.');
    return;
  }

  const privateKeyPem = normalizePem(process.env.QZ_PRIVATE_KEY);
  if (!privateKeyPem) {
    sendText(
      res,
      503,
      'Clé privée QZ Tray manquante sur le serveur. Ajoutez la variable QZ_PRIVATE_KEY dans Vercel (Settings > Environment Variables) puis redéployez.'
    );
    return;
  }

  if (/BEGIN CERTIFICATE/i.test(privateKeyPem) && !/PRIVATE KEY/i.test(privateKeyPem)) {
    sendText(
      res,
      500,
      'QZ_PRIVATE_KEY contient un certificat public au lieu d’une clé privée.'
    );
    return;
  }

  if (/ENCRYPTED PRIVATE KEY/i.test(privateKeyPem)) {
    sendText(
      res,
      500,
      'QZ_PRIVATE_KEY est chiffrée par mot de passe. Utilisez une clé privée RSA PEM non chiffrée.'
    );
    return;
  }

  if (!/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(privateKeyPem)) {
    sendText(
      res,
      500,
      'Format PEM invalide dans QZ_PRIVATE_KEY : la ligne « -----BEGIN PRIVATE KEY----- » est absente.'
    );
    return;
  }

  const body = await readJsonBody(req);
  if (!body) {
    sendText(res, 400, 'Corps JSON invalide.');
    return;
  }

  const payload =
    typeof body.toSign === 'string'
      ? body.toSign
      : typeof body.request === 'string'
      ? body.request
      : '';

  if (!payload) {
    sendText(res, 400, 'Données à signer manquantes.');
    return;
  }

  if (payload.length > 16384) {
    sendText(res, 413, 'Données à signer trop volumineuses.');
    return;
  }

  try {
    const keyObj = crypto.createPrivateKey({ key: privateKeyPem, format: 'pem' });
    const signer = crypto.createSign('SHA512');
    signer.update(payload);
    signer.end();
    const signature = signer.sign(keyObj, 'base64');
    sendText(res, 200, signature);
  } catch {
    sendText(
      res,
      500,
      'Échec de la signature SHA-512. Vérifiez que QZ_PRIVATE_KEY contient une clé privée RSA PEM valide.'
    );
  }
}
