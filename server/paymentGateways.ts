import crypto from 'crypto';
import { isProductionRuntime } from './security.ts';
import type { PaymentProviderCode, PaymentProviderConfig } from './types.ts';

export class PaymentIntegrationInactiveError extends Error {
  status = 503;
  code = 'INTEGRATION_INACTIVE';

  constructor(message: string) {
    super(message);
    this.name = 'PaymentIntegrationInactiveError';
  }
}

export interface MarkupPayUpstreamServiceStatus {
  service: string;
  status: string;
  error?: string | null;
  statusCode?: number | null;
}

export class MarkupPayGatewayUnavailableError extends Error {
  status = 503;
  code = 'GATEWAY_UNAVAILABLE';
  upstreamHttpStatus: number | null;
  retryable = true;
  upstreamServices: MarkupPayUpstreamServiceStatus[];

  constructor(
    message: string,
    upstreamHttpStatus: number | null = 502,
    upstreamServices: MarkupPayUpstreamServiceStatus[] = []
  ) {
    super(message);
    this.name = 'MarkupPayGatewayUnavailableError';
    this.upstreamHttpStatus = upstreamHttpStatus;
    this.upstreamServices = upstreamServices;
  }
}

export const DEFAULT_GHANA_PAYMENT_PROVIDERS: PaymentProviderConfig[] = [
  {
    code: 'PAYSTACK',
    name: 'Paystack Ghana',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 50000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://paystack.com/docs/api/',
    envKeys: ['PAYSTACK_SECRET_KEY', 'PAYSTACK_PUBLIC_KEY'],
    notes: 'Supports Cards, MTN MoMo, Telecel Cash, AirtelTigo Money with HMAC-SHA512 webhook verification.',
  },
  {
    code: 'HUBTEL',
    name: 'Hubtel Checkout',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 25000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://developers.hubtel.com/',
    envKeys: ['HUBTEL_CLIENT_ID', 'HUBTEL_CLIENT_SECRET', 'HUBTEL_MERCHANT_ACCOUNT'],
    notes: 'Direct Receive Money prompt and Online Checkout for Ghana mobile money & cards.',
  },
  {
    code: 'EXPRESSPAY',
    name: 'ExpressPay GH',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 30000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://expresspaygh.com/api/',
    envKeys: ['EXPRESSPAY_MERCHANT_ID', 'EXPRESSPAY_API_KEY'],
    notes: 'Requires merchant onboarding and server-side query verification before crediting wallets.',
  },
  {
    code: 'FLUTTERWAVE',
    name: 'Flutterwave Ghana',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 50000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://developer.flutterwave.com/docs/',
    envKeys: ['FLUTTERWAVE_SECRET_KEY', 'FLUTTERWAVE_SECRET_HASH'],
    notes: 'Supports Ghana Mobile Money & cards with verif-hash webhook validation.',
  },
  {
    code: 'KORA',
    name: 'Kora (Korapay)',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 40000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://developers.korapay.com/',
    envKeys: ['KORA_SECRET_KEY'],
    notes: 'HMAC-SHA256 x-korapay-signature verification required on charge callbacks.',
  },
  {
    code: 'PAYSWITCH',
    name: 'PaySwitch (TheTeller)',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 25000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://docs.theteller.net/',
    envKeys: ['PAYSWITCH_MERCHANT_ID', 'PAYSWITCH_API_USER', 'PAYSWITCH_API_KEY'],
    notes: 'Ghana-licensed payment processor for MoMo collections and bank disbursements.',
  },
  {
    code: 'BLUEPAY',
    name: 'BluePay Africa',
    category: 'AGGREGATOR',
    enabled: false,
    mode: 'SANDBOX',
    supportsDirectInit: false,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 20000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://bluepayafrica.com/',
    envKeys: ['BLUEPAY_SECRET_KEY'],
    notes: 'Enable after merchant onboarding and confirming official API endpoint credentials.',
  },
  {
    code: 'MARKUP_PAY',
    name: 'Markup Pay',
    category: 'AGGREGATOR',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 50000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://docs.markuppay.com/',
    envKeys: ['MARKUP_PAY_API_KEY', 'MARKUP_PAY_API_SECRET', 'MARKUP_PAY_WEBHOOK_SECRET'],
    notes: 'Exclusive STRIKEBET deposit gateway (MarkupPay API v1). Credits wallet only after verified payment confirmation.',
  },
  {
    code: 'MTN_MOMO',
    name: 'MTN Mobile Money',
    category: 'MOBILE_MONEY',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 50000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://momodeveloper.mtn.com/',
    envKeys: ['MTN_MOMO_SUBSCRIPTION_KEY', 'MTN_MOMO_API_USER', 'MTN_MOMO_API_KEY'],
    notes: 'Uses MTN MoMo Collections RequestToPay API and Disbursements API for payouts.',
  },
  {
    code: 'TELECEL_CASH',
    name: 'Telecel Cash',
    category: 'MOBILE_MONEY',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: false,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 50000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://telecel.com.gh/',
    envKeys: ['TELECEL_CASH_API_KEY'],
    notes: 'Can run via direct Telecel merchant onboarding or routed through Paystack / Hubtel / PaySwitch.',
  },
  {
    code: 'AIRTELTIGO_MONEY',
    name: 'AirtelTigo Money',
    category: 'MOBILE_MONEY',
    enabled: true,
    mode: 'SANDBOX',
    supportsDirectInit: false,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 50000,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 100000,
    docsUrl: 'https://at.com.gh/',
    envKeys: ['AIRTELTIGO_API_KEY'],
    notes: 'Can run via AT Money merchant onboarding or routed through a licensed Ghana aggregator.',
  },
];

const DEFAULT_MARKUP_PAY_BASE_URL = 'https://api-gateway.markuppay.com';
const MARKUP_PAY_INIT_PATH = '/v1/payments/initiate';
const MARKUP_PAY_STATUS_PATH_TEMPLATE = '/v1/payments/:reference/status';

type MarkupPaySecretType =
  | 'LIVE_SECRET'
  | 'TEST_SECRET'
  | 'WEBHOOK_SECRET_MISMATCH'
  | 'PUBLIC_KEY_MISMATCH'
  | 'CUSTOM'
  | 'MISSING';

function sanitizeEnvValue(raw: string | undefined): { value: string; sanitized: boolean } {
  if (!raw) return { value: '', sanitized: false };
  let cleaned = raw.replace(/[\uFEFF\u200B-\u200D\u00A0]/g, '').trim();
  // Remove accidental literal trailing \n or \r\n often injected when pasting/piping Vercel env vars
  cleaned = cleaned.replace(/(?:\\r\\n|\\n|\\r)+$/g, '').trim();
  // Strip accidental single pair of surrounding double/single quotes
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
    cleaned = cleaned.replace(/(?:\\r\\n|\\n|\\r)+$/g, '').trim();
  }
  return { value: cleaned, sanitized: cleaned !== raw };
}

function resolveFirstEnv(names: string[]): {
  value: string;
  envVar: string | null;
  sanitized: boolean;
} {
  for (const name of names) {
    const raw = process.env[name];
    if (raw && raw.trim().length > 0) {
      const { value, sanitized } = sanitizeEnvValue(raw);
      if (value.length > 0) {
        return { value, envVar: name, sanitized };
      }
    }
  }
  return { value: '', envVar: null, sanitized: false };
}

function classifyMarkupPaySecret(secret: string): MarkupPaySecretType {
  if (!secret) return 'MISSING';
  if (secret.startsWith('sk_live_')) return 'LIVE_SECRET';
  if (secret.startsWith('sk_test_')) return 'TEST_SECRET';
  if (secret.startsWith('whsec_')) return 'WEBHOOK_SECRET_MISMATCH';
  if (secret.startsWith('pk_live_') || secret.startsWith('pk_test_')) return 'PUBLIC_KEY_MISMATCH';
  return 'CUSTOM';
}

function normalizeMarkupPayBaseUrl(rawBase: string): string {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_MARKUP_PAY_BASE_URL;
  try {
    const parsed = new URL(trimmed);
    // Strip accidental trailing /v1 so endpoint paths are strictly /v1/payments/initiate
    const normalizedPath = parsed.pathname.replace(/\/+$/, '').replace(/\/v1$/i, '');
    return `${parsed.origin}${normalizedPath}`;
  } catch {
    return trimmed;
  }
}

function readMarkupPayCredentials() {
  const keyRes = resolveFirstEnv([
    'MARKUP_PAY_API_KEY',
    'MARKUPPAY_API_KEY',
    'MARKUP_PAY_PUBLIC_KEY',
    'MARKUPPAY_PUBLIC_KEY',
  ]);
  const secretRes = resolveFirstEnv([
    'MARKUP_PAY_API_SECRET',
    'MARKUPPAY_API_SECRET',
    'MARKUP_PAY_SECRET_KEY',
    'MARKUPPAY_SECRET_KEY',
  ]);
  const webhookRes = resolveFirstEnv([
    'MARKUP_PAY_WEBHOOK_SECRET',
    'MARKUPPAY_WEBHOOK_SECRET',
  ]);
  const baseRes = resolveFirstEnv(['MARKUP_PAY_BASE_URL', 'MARKUPPAY_BASE_URL']);
  const baseUrl = normalizeMarkupPayBaseUrl(baseRes.value || DEFAULT_MARKUP_PAY_BASE_URL);

  return {
    apiKey: keyRes.value,
    apiSecret: secretRes.value,
    webhookSecret: webhookRes.value,
    baseUrl,
    apiKeyEnvVar: keyRes.envVar,
    apiSecretEnvVar: secretRes.envVar,
    webhookSecretEnvVar: webhookRes.envVar,
    baseUrlEnvVar: baseRes.envVar,
    apiKeySanitized: keyRes.sanitized,
    apiSecretSanitized: secretRes.sanitized,
    apiKeyLength: keyRes.value.length,
    apiSecretLength: secretRes.value.length,
    secretType: classifyMarkupPaySecret(secretRes.value),
  };
}

export interface MarkupPayConfigStatus {
  configured: boolean;
  apiVersion: 'v1';
  baseUrl: string;
  initEndpoint: string;
  statusEndpoint: string;
  hasPublicKey: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  keyType: 'LIVE' | 'TEST' | 'UNKNOWN' | 'MISSING';
  secretType: MarkupPaySecretType;
  keySecretModeMismatch: boolean;
  apiKeyEnvVar: string | null;
  apiSecretEnvVar: string | null;
  apiKeySanitized: boolean;
  apiSecretSanitized: boolean;
  missingEnvKeys: string[];
}

export function getMarkupPayConfigStatus(): MarkupPayConfigStatus {
  const creds = readMarkupPayCredentials();
  const hasPublicKey = Boolean(creds.apiKey);
  const hasSecretKey = Boolean(creds.apiSecret);
  const hasWebhookSecret = Boolean(creds.webhookSecret);
  const missingEnvKeys: string[] = [];
  if (!hasPublicKey) missingEnvKeys.push('MARKUP_PAY_API_KEY');
  if (!hasSecretKey) missingEnvKeys.push('MARKUP_PAY_API_SECRET');

  const keyType: MarkupPayConfigStatus['keyType'] = !creds.apiKey
    ? 'MISSING'
    : creds.apiKey.startsWith('pk_live_')
      ? 'LIVE'
      : creds.apiKey.startsWith('pk_test_')
        ? 'TEST'
        : 'UNKNOWN';

  const keySecretModeMismatch =
    creds.secretType === 'WEBHOOK_SECRET_MISMATCH' ||
    creds.secretType === 'PUBLIC_KEY_MISMATCH' ||
    (keyType === 'LIVE' && creds.secretType === 'TEST_SECRET') ||
    (keyType === 'TEST' && creds.secretType === 'LIVE_SECRET');

  return {
    configured: missingEnvKeys.length === 0,
    apiVersion: 'v1',
    baseUrl: creds.baseUrl,
    initEndpoint: MARKUP_PAY_INIT_PATH,
    statusEndpoint: MARKUP_PAY_STATUS_PATH_TEMPLATE,
    hasPublicKey,
    hasSecretKey,
    hasWebhookSecret,
    keyType,
    secretType: creds.secretType,
    keySecretModeMismatch,
    apiKeyEnvVar: creds.apiKeyEnvVar,
    apiSecretEnvVar: creds.apiSecretEnvVar,
    apiKeySanitized: creds.apiKeySanitized,
    apiSecretSanitized: creds.apiSecretSanitized,
    missingEnvKeys,
  };
}

export interface MarkupPaySigningDiagnostics {
  method: string;
  signingPath: string;
  timestamp: string;
  serverUtcIso: string;
  bodyByteLength: number;
  bodyHashPrefix: string;
  signingKeyEncoding: 'base64(sha256(apiSecret))';
  signingKeyLength: number;
  signaturePrefix: string;
  signatureFormatValid: boolean;
  headerNames: string[];
}

export interface MarkupPayProbeResult {
  configured: boolean;
  keyType: MarkupPayConfigStatus['keyType'];
  secretType: MarkupPaySecretType;
  keySecretModeMismatch: boolean;
  apiKeyEnvVar: string | null;
  apiSecretEnvVar: string | null;
  apiKeyLength: number;
  apiSecretLength: number;
  apiKeySanitized: boolean;
  apiSecretSanitized: boolean;
  endpoint: string;
  httpStatus: number | null;
  authAccepted: boolean;
  errorCode: string | null;
  message: string;
  diagnosticHint: string | null;
  signingDiagnostics: MarkupPaySigningDiagnostics | null;
  upstreamServices?: MarkupPayUpstreamServiceStatus[];
  checkedAt: string;
}

export async function checkMarkupPayGatewayServices(
  baseUrlOverride?: string
): Promise<MarkupPayUpstreamServiceStatus[]> {
  try {
    const base = normalizeMarkupPayBaseUrl(baseUrlOverride || readMarkupPayCredentials().baseUrl);
    const { url } = buildSafeMarkupPayUrl(base, '/api/v1/Gateway/services/connectivity');
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      services?: Array<{
        service?: unknown;
        status?: unknown;
        error?: unknown;
        statusCode?: unknown;
      }>;
    };
    if (!Array.isArray(data.services)) return [];
    return data.services.map((s) => ({
      service: typeof s.service === 'string' ? s.service : 'Unknown',
      status: typeof s.status === 'string' ? s.status : 'unknown',
      error: typeof s.error === 'string' ? s.error : null,
      statusCode: typeof s.statusCode === 'number' ? s.statusCode : null,
    }));
  } catch {
    return [];
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildInvalidSignatureHint(status: MarkupPayConfigStatus): string {
  if (status.secretType === 'WEBHOOK_SECRET_MISMATCH') {
    return 'MARKUP_PAY_API_SECRET starts with whsec_ (a webhook secret). Replace MARKUP_PAY_API_SECRET with your Markup Pay API Secret (sk_live_...), and keep whsec_... in MARKUP_PAY_WEBHOOK_SECRET.';
  }
  if (status.secretType === 'PUBLIC_KEY_MISMATCH') {
    return 'MARKUP_PAY_API_SECRET starts with pk_ (a public API key). Set MARKUP_PAY_API_SECRET to the secret paired with MARKUP_PAY_API_KEY.';
  }
  if (status.keySecretModeMismatch) {
    return `Mode mismatch: MARKUP_PAY_API_KEY is ${status.keyType} while MARKUP_PAY_API_SECRET is ${status.secretType}. Both must belong to the same live key pair.`;
  }
  return 'Request signing matches MarkupPay v1 (BASE64(SHA256(secret)) + v1=HMAC_SHA256). Verify that MARKUP_PAY_API_SECRET in Vercel Production is the exact, uncorrupted secret paired with MARKUP_PAY_API_KEY and redeploy.';
}

/**
 * Performs a safe, read-only, zero-charge signed GET request against MarkupPay's
 * status endpoint with a synthetic reference to verify live API key + HMAC-SHA256 signing.
 * Never logs or returns API keys, secrets, or full signatures.
 */
export async function probeMarkupPayAuth(): Promise<MarkupPayProbeResult> {
  const status = getMarkupPayConfigStatus();
  const creds = readMarkupPayCredentials();
  const checkedAt = new Date().toISOString();
  const probeRef = 'STRIKEBET-AUTH-PROBE';

  if (!status.configured) {
    return {
      configured: false,
      keyType: status.keyType,
      secretType: status.secretType,
      keySecretModeMismatch: status.keySecretModeMismatch,
      apiKeyEnvVar: creds.apiKeyEnvVar,
      apiSecretEnvVar: creds.apiSecretEnvVar,
      apiKeyLength: creds.apiKeyLength,
      apiSecretLength: creds.apiSecretLength,
      apiKeySanitized: creds.apiKeySanitized,
      apiSecretSanitized: creds.apiSecretSanitized,
      endpoint: `${status.baseUrl}/v1/payments/${probeRef}/status`,
      httpStatus: null,
      authAccepted: false,
      errorCode: 'MISSING_KEYS',
      message: `Missing keys: ${status.missingEnvKeys.join(', ')}`,
      diagnosticHint: `Configure ${status.missingEnvKeys.join(' and ')} in server environment variables.`,
      signingDiagnostics: null,
      checkedAt,
    };
  }

  try {
    const { url, path } = buildSafeMarkupPayUrl(
      creds.baseUrl,
      MARKUP_PAY_STATUS_PATH_TEMPLATE,
      probeRef
    );
    const signed = buildMarkupPaySignedRequest({
      method: 'GET',
      pathWithoutQuery: path,
      rawBody: '',
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      includeJsonContentType: false,
    });
    const [res, upstreamServices] = await Promise.all([
      fetch(url, {
        method: 'GET',
        headers: signed.headers,
        signal: AbortSignal.timeout(15000),
      }),
      checkMarkupPayGatewayServices(creds.baseUrl),
    ]);
    const rawText = await res.text();
    let body: Record<string, unknown> = {};
    try {
      body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      body = {};
    }

    const errObj = (body.error && typeof body.error === 'object' ? body.error : null) as Record<
      string,
      unknown
    > | null;
    const errorCode =
      (errObj && typeof errObj.code === 'string' && errObj.code) ||
      (typeof body.code === 'string' ? body.code : null);
    const rawMsg =
      (typeof body.message === 'string' && body.message.trim()) ||
      (errObj && typeof errObj.message === 'string' && errObj.message.trim()) ||
      sanitizeForLog(rawText) ||
      `HTTP ${res.status}`;

    console.info(
      `[MarkupPay Probe] GET ${path} -> HTTP ${res.status} | code=${errorCode ?? 'NONE'} | keyVar=${creds.apiKeyEnvVar}(len=${creds.apiKeyLength},sanitized=${creds.apiKeySanitized}) | secretVar=${creds.apiSecretEnvVar}(type=${creds.secretType},len=${creds.apiSecretLength},sanitized=${creds.apiSecretSanitized}) | ts=${signed.diagnostics.timestamp} | bodyHash=${signed.diagnostics.bodyHashPrefix}... | sig=${signed.diagnostics.signaturePrefix} | msg=${sanitizeForLog(rawMsg)}`
    );

    const authAccepted =
      res.status !== 401 &&
      res.status !== 403 &&
      errorCode !== 'INVALID_API_KEY' &&
      errorCode !== 'INVALID_SIGNATURE';

    const degradedServices = upstreamServices.filter(
      (s) => s.status.toLowerCase() !== 'healthy'
    );
    const diagnosticHint =
      errorCode === 'INVALID_SIGNATURE'
        ? buildInvalidSignatureHint(status)
        : !authAccepted
          ? 'Verify MARKUP_PAY_API_KEY and MARKUP_PAY_API_SECRET match your active Markup Pay account.'
          : res.status >= 502 || degradedServices.length > 0
            ? `MarkupPay upstream service notice: ${degradedServices.map((s) => `${s.service} (${s.status})`).join(', ') || `HTTP ${res.status}`}.`
            : null;

    return {
      configured: true,
      keyType: status.keyType,
      secretType: status.secretType,
      keySecretModeMismatch: status.keySecretModeMismatch,
      apiKeyEnvVar: creds.apiKeyEnvVar,
      apiSecretEnvVar: creds.apiSecretEnvVar,
      apiKeyLength: creds.apiKeyLength,
      apiSecretLength: creds.apiSecretLength,
      apiKeySanitized: creds.apiKeySanitized,
      apiSecretSanitized: creds.apiSecretSanitized,
      endpoint: url,
      httpStatus: res.status,
      authAccepted,
      errorCode,
      message: sanitizeForLog(rawMsg),
      diagnosticHint,
      signingDiagnostics: signed.diagnostics,
      upstreamServices,
      checkedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error reaching MarkupPay.';
    return {
      configured: true,
      keyType: status.keyType,
      secretType: status.secretType,
      keySecretModeMismatch: status.keySecretModeMismatch,
      apiKeyEnvVar: creds.apiKeyEnvVar,
      apiSecretEnvVar: creds.apiSecretEnvVar,
      apiKeyLength: creds.apiKeyLength,
      apiSecretLength: creds.apiSecretLength,
      apiKeySanitized: creds.apiKeySanitized,
      apiSecretSanitized: creds.apiSecretSanitized,
      endpoint: `${status.baseUrl}/v1/payments/${probeRef}/status`,
      httpStatus: null,
      authAccepted: false,
      errorCode: 'NETWORK_ERROR',
      message: sanitizeForLog(msg),
      diagnosticHint: 'Check outbound network connectivity to https://api-gateway.markuppay.com.',
      signingDiagnostics: null,
      checkedAt,
    };
  }
}

/**
 * Official MarkupPay Gateway API v1 request signing (https://docs.markuppay.com/):
 * key       = BASE64(SHA256(API_SECRET))
 * bodyHash  = lowercase_hex(SHA256(EXACT_REQUEST_BODY))
 * payload   = METHOD + "\n" + PATH_WITHOUT_QUERY + "\n" + TIMESTAMP + "\n" + bodyHash
 * signature = lowercase_hex(HMAC_SHA256(key, payload))
 * X-Signature: "v1=" + signature
 */
export function buildMarkupPaySignedRequest(params: {
  method: string;
  pathWithoutQuery: string;
  rawBody: string;
  apiKey: string;
  apiSecret: string;
  includeJsonContentType?: boolean;
  timestampOverride?: string;
}): {
  headers: Record<string, string>;
  rawBody: string;
  diagnostics: MarkupPaySigningDiagnostics;
} {
  const methodUpper = params.method.trim().toUpperCase();
  // Always strip any query string defensively so signing path never includes ?...
  const cleanPath = params.pathWithoutQuery.split('?')[0];
  const exactBody = params.rawBody ?? '';
  const timestamp = params.timestampOverride ?? Math.floor(Date.now() / 1000).toString();

  const bodyHash = crypto
    .createHash('sha256')
    .update(exactBody, 'utf8')
    .digest('hex')
    .toLowerCase();
  const payload = [methodUpper, cleanPath, timestamp, bodyHash].join('\n');
  const signingKey = crypto
    .createHash('sha256')
    .update(params.apiSecret, 'utf8')
    .digest('base64');
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(payload, 'utf8')
    .digest('hex')
    .toLowerCase();

  const xSignature = `v1=${signature}`;
  const headers: Record<string, string> = {
    'X-Api-Key': params.apiKey,
    'X-Timestamp': timestamp,
    'X-Signature': xSignature,
    Accept: 'application/json',
  };
  if (params.includeJsonContentType ?? (methodUpper === 'POST' || methodUpper === 'PUT' || methodUpper === 'PATCH')) {
    headers['Content-Type'] = 'application/json';
  }

  return {
    headers,
    rawBody: exactBody,
    diagnostics: {
      method: methodUpper,
      signingPath: cleanPath,
      timestamp,
      serverUtcIso: new Date().toISOString(),
      bodyByteLength: Buffer.byteLength(exactBody, 'utf8'),
      bodyHashPrefix: bodyHash.slice(0, 12),
      signingKeyEncoding: 'base64(sha256(apiSecret))',
      signingKeyLength: signingKey.length,
      signaturePrefix: `v1=${signature.slice(0, 8)}...`,
      signatureFormatValid: /^v1=[a-f0-9]{64}$/.test(xSignature),
      headerNames: Object.keys(headers),
    },
  };
}

export function signMarkupPayRequest(
  method: string,
  pathWithoutQuery: string,
  rawBody: string,
  apiKey: string,
  apiSecret: string,
  options?: { includeJsonContentType?: boolean; timestampOverride?: string }
): Record<string, string> {
  return buildMarkupPaySignedRequest({
    method,
    pathWithoutQuery,
    rawBody,
    apiKey,
    apiSecret,
    includeJsonContentType: options?.includeJsonContentType,
    timestampOverride: options?.timestampOverride,
  }).headers;
}

function normalizeGhanaPhone(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, '');
  if (digits.startsWith('00233') && digits.length >= 14) {
    digits = digits.slice(2);
  }
  // Handle common mistake "+233 024..." (13 digits starting with 2330)
  if (digits.startsWith('2330') && digits.length === 13) {
    return `233${digits.slice(4)}`;
  }
  if (digits.startsWith('233') && digits.length === 12) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return `233${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[25][0-9]{8}$/.test(digits)) {
    return `233${digits}`;
  }
  return digits;
}

function sanitizeForLog(raw: string): string {
  return raw
    .replace(/(pk_live_|pk_test_|sk_live_|sk_test_|whsec_)[A-Za-z0-9_-]+/g, '$1[REDACTED]')
    .slice(0, 600);
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const parts = host.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    const [a, b] = parts.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function buildSafeMarkupPayUrl(baseRaw: string, pathTemplate: string, reference?: string): {
  url: string;
  path: string;
} {
  const base = normalizeMarkupPayBaseUrl(baseRaw);
  const parsedBase = new URL(base);
  if (parsedBase.protocol !== 'https:' || isBlockedHostname(parsedBase.hostname)) {
    throw new Error('MARKUP_PAY_BASE_URL must be a public HTTPS URL.');
  }
  let cleanPath = pathTemplate.trim().split('?')[0];
  if (!cleanPath.startsWith('/')) cleanPath = `/${cleanPath}`;
  if (reference !== undefined) {
    cleanPath = cleanPath.replace(':reference', encodeURIComponent(reference));
  }
  const finalUrl = new URL(`${base}${cleanPath}`);
  if (
    finalUrl.protocol !== 'https:' ||
    finalUrl.origin !== parsedBase.origin ||
    isBlockedHostname(finalUrl.hostname)
  ) {
    throw new Error('Invalid MarkupPay endpoint path.');
  }
  // Path used for HMAC signing never contains a query string
  return { url: finalUrl.toString(), path: finalUrl.pathname };
}

function safeHttpsCheckoutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' || isBlockedHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isProviderConfigured(provider: PaymentProviderConfig): boolean {
  if (provider.code === 'MARKUP_PAY') return getMarkupPayConfigStatus().configured;
  if (provider.envKeys.length === 0) return false;
  return provider.envKeys.every((key) => Boolean(process.env[key]?.trim()));
}

export interface InitPaymentResult {
  checkoutUrl: string | null;
  providerReference: string | null;
  status: 'INITIATED' | 'PENDING';
  message: string;
}

async function checkExistingMarkupPayReference(
  creds: ReturnType<typeof readMarkupPayCredentials>,
  reference: string
): Promise<InitPaymentResult | null> {
  try {
    const { url, path } = buildSafeMarkupPayUrl(
      creds.baseUrl,
      MARKUP_PAY_STATUS_PATH_TEMPLATE,
      reference
    );
    const headers = signMarkupPayRequest('GET', path, '', creds.apiKey, creds.apiSecret, {
      includeJsonContentType: false,
    });
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const rawText = await res.text();
    let body: Record<string, unknown> = {};
    try {
      body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      return null;
    }
    if (body.success === false) return null;
    const mpStatus = String(body.status ?? '').trim().toLowerCase();
    if (!mpStatus || mpStatus === 'failed' || mpStatus === 'cancelled' || mpStatus === 'not_found') {
      return null;
    }
    const checkoutUrl = safeHttpsCheckoutUrl(body.paymentUrl);
    const providerReference = String(body.reference ?? reference).trim() || reference;
    return {
      checkoutUrl,
      providerReference,
      status: checkoutUrl ? 'INITIATED' : 'PENDING',
      message: checkoutUrl
        ? 'MarkupPay checkout link created. Complete payment; your wallet updates only after verified confirmation.'
        : 'Approve the mobile money prompt on your phone. Your wallet updates only after verified confirmation.',
    };
  } catch {
    return null;
  }
}

export async function initializeProviderDeposit(params: {
  provider: PaymentProviderConfig;
  reference: string;
  amountGhs: number;
  email: string;
  phone: string;
  customerName?: string;
  network?: 'MTN' | 'TELECEL' | 'ATL';
  method?: 'mobilemoney' | 'card' | 'bank';
  callbackUrl: string;
  webhookUrl?: string;
}): Promise<InitPaymentResult> {
  const {
    provider,
    reference,
    amountGhs,
    email,
    phone,
    customerName,
    network = 'MTN',
    method = 'mobilemoney',
    callbackUrl,
  } = params;
  const configured = isProviderConfigured(provider);

  if (!configured) {
    if (isProductionRuntime()) {
      throw new PaymentIntegrationInactiveError(
        `${provider.name} is inactive until its live server credentials are configured.`
      );
    }
    return {
      checkoutUrl: null,
      providerReference: `SBX-${provider.code}-${reference.slice(-8)}`,
      status: 'PENDING',
      message: `${provider.name} credentials are not yet set in local dev env (${provider.envKeys.join(', ')}). Request logged in local Sandbox Pending state.`,
    };
  }

  const isMarkupPayTestKey =
    provider.code === 'MARKUP_PAY' && getMarkupPayConfigStatus().keyType === 'TEST';

  if (provider.mode === 'SANDBOX' || isMarkupPayTestKey) {
    return {
      checkoutUrl: null,
      providerReference: `SBX-${provider.code}-${reference.slice(-8)}`,
      status: 'PENDING',
      message: `Sandbox request created with ${provider.name}. Awaiting verified webhook confirmation before crediting sandbox wallet.`,
    };
  }

  // Official MarkupPay Gateway API v1: POST /v1/payments/initiate
  // Safe idempotent retry only on transient HTTP 502/503/504 after verifying via status endpoint
  // that the reference was NOT already created upstream.
  if (provider.code === 'MARKUP_PAY') {
    const creds = readMarkupPayCredentials();
    const mpConfig = getMarkupPayConfigStatus();
    if (creds.apiKey.startsWith('pk_test_') && creds.baseUrl.includes('api-gateway.markuppay.com')) {
      throw new Error(
        'MarkupPay live API (https://api-gateway.markuppay.com) refuses test keys (pk_test_). Configure a pk_live_ key or keep Markup Pay in SANDBOX mode.'
      );
    }

    const { url, path } = buildSafeMarkupPayUrl(creds.baseUrl, MARKUP_PAY_INIT_PATH);
    if (path !== MARKUP_PAY_INIT_PATH) {
      throw new Error(`Unexpected MarkupPay initiation signing path: ${path}`);
    }
    const normalizedPhone = normalizeGhanaPhone(phone);
    if (method === 'mobilemoney' && !/^233\d{9}$/.test(normalizedPhone)) {
      throw new Error(
        'Enter a valid 10-digit Ghana Mobile Money number (e.g. 0241234567 or +233241234567).'
      );
    }
    const mappedNetwork =
      network === 'ATL' ? 'AIRTELTIGO' : network === 'TELECEL' ? 'TELECEL' : 'MTN';
    const safeCallbackUrl =
      safeHttpsCheckoutUrl(callbackUrl) ??
      `https://www.strikebet.online/?paymentRef=${encodeURIComponent(reference)}`;

    const requestBodyObj: Record<string, unknown> = {
      amount: Math.round(amountGhs * 100) / 100, // main unit (GHS cedis, NOT pesewas)
      currency: 'GHS',
      method,
      reference,
      description: `STRIKEBET deposit ${reference}`,
      callbackUrl: safeCallbackUrl,
      metadata: {
        reference,
        source: 'STRIKEBET',
      },
    };
    if (method === 'mobilemoney') {
      requestBodyObj.customerPhone = normalizedPhone;
      requestBodyObj.network = mappedNetwork;
    }
    if (customerName?.trim()) requestBodyObj.customerName = customerName.trim();
    if (email?.trim()) requestBodyObj.customerEmail = email.trim();

    // Serialize ONCE so the exact same UTF-8 JSON string is hashed and transmitted
    const exactRequestBody = JSON.stringify(requestBodyObj);
    const maxAttempts = 3;
    let lastHttpStatus: number | null = null;
    let lastRawText = '';
    let lastBody: Record<string, unknown> = {};
    let lastErrCode: string | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const signed = buildMarkupPaySignedRequest({
        method: 'POST',
        pathWithoutQuery: MARKUP_PAY_INIT_PATH,
        rawBody: exactRequestBody,
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
        includeJsonContentType: true,
      });

      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: signed.headers,
          body: signed.rawBody,
          signal: AbortSignal.timeout(25000),
        });
      } catch (netErr) {
        const netMsg = netErr instanceof Error ? netErr.message : 'Network timeout';
        console.warn(
          `[MarkupPay] POST ${signed.diagnostics.signingPath} attempt ${attempt}/${maxAttempts} network error: ${sanitizeForLog(netMsg)}`
        );
        // Check status first so we never create a duplicate charge if MarkupPay received it
        const existing = await checkExistingMarkupPayReference(creds, reference);
        if (existing) return existing;
        if (attempt < maxAttempts) {
          await sleepMs(attempt * 900);
          continue;
        }
        const services = await checkMarkupPayGatewayServices(creds.baseUrl);
        throw new MarkupPayGatewayUnavailableError(
          'Unable to reach MarkupPay right now. No funds were deducted — please tap Try Again in a moment.',
          null,
          services
        );
      }

      lastHttpStatus = res.status;
      lastRawText = await res.text();
      lastBody = {};
      try {
        lastBody = lastRawText ? (JSON.parse(lastRawText) as Record<string, unknown>) : {};
      } catch {
        lastBody = {};
      }

      const errObj = (lastBody.error && typeof lastBody.error === 'object' ? lastBody.error : null) as Record<
        string,
        unknown
      > | null;
      lastErrCode =
        (errObj && typeof errObj.code === 'string' && errObj.code) ||
        (typeof lastBody.code === 'string' ? lastBody.code : null);

      // Safe diagnostic log (never logs API keys, API secrets, signing keys, or full signatures)
      console.info(
        `[MarkupPay] POST ${signed.diagnostics.signingPath} (attempt ${attempt}/${maxAttempts}) -> HTTP ${res.status} | net=${mappedNetwork} | code=${lastErrCode ?? 'NONE'} | keyVar=${creds.apiKeyEnvVar}(type=${mpConfig.keyType},len=${creds.apiKeyLength},sanitized=${creds.apiKeySanitized}) | secretVar=${creds.apiSecretEnvVar}(type=${creds.secretType},len=${creds.apiSecretLength},sanitized=${creds.apiSecretSanitized},mismatch=${mpConfig.keySecretModeMismatch}) | ts=${signed.diagnostics.timestamp} | bodyBytes=${signed.diagnostics.bodyByteLength} | bodyHash=${signed.diagnostics.bodyHashPrefix}... | sig=${signed.diagnostics.signaturePrefix} | body=${sanitizeForLog(lastRawText)}`
      );

      // Handle transient upstream gateway errors (502/503/504) with status-verified retry
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        const existing = await checkExistingMarkupPayReference(creds, reference);
        if (existing) return existing;
        if (attempt < maxAttempts) {
          await sleepMs(attempt * 900);
          continue;
        }
        const services = await checkMarkupPayGatewayServices(creds.baseUrl);
        const unreachable = services.filter((s) => s.status.toLowerCase() !== 'healthy');
        const mtnHealthy = services.some(
          (s) => s.service.toLowerCase().includes('mtn') && s.status.toLowerCase() === 'healthy'
        );
        const upstreamMsg =
          (typeof lastBody.message === 'string' && lastBody.message.trim()) ||
          (errObj && typeof errObj.message === 'string' && errObj.message.trim()) ||
          '';
        let friendlyMessage: string;
        if (unreachable.length > 0 && mappedNetwork !== 'MTN' && mtnHealthy) {
          friendlyMessage = `MarkupPay's ${unreachable.map((s) => s.service).join('/')} service is temporarily unreachable for ${mappedNetwork} right now. No funds were deducted — please try MTN Mobile Money or retry shortly.`;
        } else if (unreachable.length > 0) {
          friendlyMessage = `MarkupPay's upstream payment service (${unreachable.map((s) => s.service).join(', ')}) is temporarily unavailable (HTTP ${res.status}). No funds were deducted — please retry in a few moments.`;
        } else if (upstreamMsg) {
          friendlyMessage = `${upstreamMsg} (HTTP ${res.status}). No funds were deducted — please retry shortly.`;
        } else {
          friendlyMessage = `MarkupPay payment gateway is temporarily unavailable (HTTP ${res.status}). No funds were deducted — please tap Try Again in a few moments.`;
        }
        throw new MarkupPayGatewayUnavailableError(friendlyMessage, res.status, services);
      }

      const msg =
        (typeof lastBody.message === 'string' && lastBody.message.trim()) ||
        (errObj && typeof errObj.message === 'string' && errObj.message.trim()) ||
        `MarkupPay initialization failed (HTTP ${res.status}).`;
      const errCode = lastErrCode ? ` [${lastErrCode}]` : '';

      // Per official docs: HTTP 200 can still carry success: false
      if (!res.ok || lastBody.success === false) {
        if (lastErrCode === 'INVALID_SIGNATURE') {
          throw new Error(`${msg}${errCode} — ${buildInvalidSignatureHint(mpConfig)}`);
        }
        throw new Error(`${msg}${errCode}`);
      }

      const checkoutUrl = safeHttpsCheckoutUrl(lastBody.paymentUrl);
      const providerReference = String(lastBody.reference ?? reference).trim();
      const mpStatus = String(lastBody.status ?? 'pending').toLowerCase();

      if (mpStatus === 'failed') {
        throw new Error(msg || 'MarkupPay declined the payment initiation.');
      }

      return {
        checkoutUrl,
        providerReference: providerReference || reference,
        status: checkoutUrl ? 'INITIATED' : 'PENDING',
        message: checkoutUrl
          ? 'MarkupPay checkout link created. Complete payment; your wallet updates only after verified confirmation.'
          : (typeof lastBody.message === 'string' && lastBody.message.trim()) ||
            'Approve the mobile money prompt on your phone. Your wallet updates only after verified confirmation.',
      };
    }

    throw new MarkupPayGatewayUnavailableError(
      `MarkupPay payment gateway is temporarily unavailable (HTTP ${lastHttpStatus ?? 502}). No funds were deducted — please retry shortly.`,
      lastHttpStatus
    );
  }

  // Official server-side initialization for Paystack Ghana
  if (provider.code === 'PAYSTACK') {
    const secret = process.env.PAYSTACK_SECRET_KEY!.trim();
    const res = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        amount: Math.round(amountGhs * 100), // pesewas
        currency: 'GHS',
        reference,
        callback_url: callbackUrl,
        metadata: { phone },
      }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await res.json()) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; reference?: string };
    };
    if (!res.ok || !body.status || !body.data?.authorization_url) {
      throw new Error(body.message || 'Paystack initialization failed');
    }
    return {
      checkoutUrl: body.data.authorization_url,
      providerReference: body.data.reference ?? reference,
      status: 'INITIATED',
      message: 'Redirecting to Paystack secure checkout. Wallet credits only after webhook verification.',
    };
  }

  // Official server-side initialization for Flutterwave Ghana
  if (provider.code === 'FLUTTERWAVE') {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY!.trim();
    const res = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: reference,
        amount: amountGhs,
        currency: 'GHS',
        redirect_url: callbackUrl,
        customer: { email, phonenumber: phone },
        payment_options: 'mobilemoneyghana,card',
      }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await res.json()) as {
      status?: string;
      message?: string;
      data?: { link?: string };
    };
    if (!res.ok || body.status !== 'success' || !body.data?.link) {
      throw new Error(body.message || 'Flutterwave initialization failed');
    }
    return {
      checkoutUrl: body.data.link,
      providerReference: reference,
      status: 'INITIATED',
      message: 'Flutterwave checkout initialized. Balance updates only after verified webhook callback.',
    };
  }

  // Official server-side initialization for Kora (Korapay)
  if (provider.code === 'KORA') {
    const secret = process.env.KORA_SECRET_KEY!.trim();
    const res = await fetch('https://api.korapay.com/merchant/api/v1/charges/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountGhs,
        currency: 'GHS',
        reference,
        redirect_url: callbackUrl,
        customer: { email },
      }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await res.json()) as {
      status?: boolean;
      message?: string;
      data?: { checkout_url?: string; reference?: string };
    };
    if (!res.ok || !body.status || !body.data?.checkout_url) {
      throw new Error(body.message || 'Kora initialization failed');
    }
    return {
      checkoutUrl: body.data.checkout_url,
      providerReference: body.data.reference ?? reference,
      status: 'INITIATED',
      message: 'Kora checkout initialized. Balance updates only after verified webhook callback.',
    };
  }

  return {
    checkoutUrl: null,
    providerReference: `${provider.code}-${reference.slice(-10)}`,
    status: 'PENDING',
    message: `${provider.name} live merchant request logged. Awaiting official callback/reconciliation before crediting wallet.`,
  };
}

export interface VerifyDepositResult {
  verified: boolean;
  status: 'VERIFIED' | 'PENDING' | 'FAILED' | 'UNCONFIGURED';
  providerReference: string | null;
  amountGhs?: number;
  message: string;
}

/**
 * Calls the provider's official server-side verification endpoint when live
 * credentials exist. Never invents endpoints or fabricates live confirmations.
 */
export async function verifyProviderDeposit(params: {
  provider: PaymentProviderConfig;
  reference: string;
}): Promise<VerifyDepositResult> {
  const { provider, reference } = params;
  const configured = isProviderConfigured(provider);

  if (provider.mode === 'SANDBOX' || !configured) {
    return {
      verified: false,
      status: 'UNCONFIGURED',
      providerReference: null,
      message: configured
        ? `${provider.name} is currently in SANDBOX mode. Use audited Sandbox Reconciliation in the Admin dashboard to test ledger crediting.`
        : `${provider.name} live credentials (${provider.envKeys.join(', ')}) are not set in server Secrets. Configure them before running live verification.`,
    };
  }

  try {
    if (provider.code === 'MARKUP_PAY') {
      const { apiKey, apiSecret, baseUrl } = readMarkupPayCredentials();
      const { url, path } = buildSafeMarkupPayUrl(
        baseUrl,
        MARKUP_PAY_STATUS_PATH_TEMPLATE,
        reference
      );
      const signedHeaders = signMarkupPayRequest('GET', path, '', apiKey, apiSecret);

      const res = await fetch(url, {
        method: 'GET',
        headers: signedHeaders,
        signal: AbortSignal.timeout(12000),
      });
      const rawText = await res.text();
      let body: Record<string, unknown> = {};
      try {
        body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        body = {};
      }

      console.info(
        `[MarkupPay] GET ${path} -> HTTP ${res.status} | body=${sanitizeForLog(rawText)}`
      );

      if (!res.ok || body.success === false) {
        const errObj = (body.error && typeof body.error === 'object' ? body.error : null) as Record<
          string,
          unknown
        > | null;
        return {
          verified: false,
          status: 'PENDING',
          providerReference: null,
          message:
            (typeof body.message === 'string' && body.message.trim()) ||
            (errObj && typeof errObj.message === 'string' && errObj.message.trim()) ||
            `MarkupPay status check returned HTTP ${res.status}.`,
        };
      }

      const rawStatus = String(body.status ?? '')
        .trim()
        .toLowerCase();
      const parsedAmount = Number(body.amount);
      const amountGhs = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;
      const providerRef = String(body.reference ?? reference).trim();

      if (rawStatus === 'successful' || rawStatus === 'completed') {
        return {
          verified: true,
          status: 'VERIFIED',
          providerReference: providerRef || reference,
          amountGhs,
          message: 'Payment verified directly with MarkupPay API v1.',
        };
      }
      if (rawStatus === 'failed' || rawStatus === 'cancelled') {
        return {
          verified: false,
          status: 'FAILED',
          providerReference: providerRef || reference,
          message: `MarkupPay reports transaction status: ${rawStatus}.`,
        };
      }
      return {
        verified: false,
        status: 'PENDING',
        providerReference: providerRef || reference,
        message: `MarkupPay status is currently ${rawStatus || 'pending'}.`,
      };
    }

    if (provider.code === 'PAYSTACK') {
      const secret = process.env.PAYSTACK_SECRET_KEY!.trim();
      const res = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(10000),
        }
      );
      const body = (await res.json()) as {
        status?: boolean;
        message?: string;
        data?: { status?: string; amount?: number; reference?: string };
      };
      if (!res.ok || !body.status) {
        return {
          verified: false,
          status: 'FAILED',
          providerReference: null,
          message: body.message || 'Paystack verification returned an error.',
        };
      }
      if (body.data?.status === 'success') {
        return {
          verified: true,
          status: 'VERIFIED',
          providerReference: body.data.reference ?? reference,
          amountGhs: typeof body.data.amount === 'number' ? body.data.amount / 100 : undefined,
          message: 'Payment verified directly with Paystack API.',
        };
      }
      if (body.data?.status === 'failed' || body.data?.status === 'abandoned') {
        return {
          verified: false,
          status: 'FAILED',
          providerReference: body.data.reference ?? reference,
          message: `Paystack reports transaction status: ${body.data.status}.`,
        };
      }
      return {
        verified: false,
        status: 'PENDING',
        providerReference: body.data?.reference ?? reference,
        message: `Paystack status is currently ${body.data?.status ?? 'pending'}.`,
      };
    }

    if (provider.code === 'FLUTTERWAVE') {
      const secret = process.env.FLUTTERWAVE_SECRET_KEY!.trim();
      const res = await fetch(
        `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(10000),
        }
      );
      const body = (await res.json()) as {
        status?: string;
        message?: string;
        data?: { status?: string; amount?: number; id?: number | string };
      };
      if (!res.ok || body.status !== 'success') {
        return {
          verified: false,
          status: 'PENDING',
          providerReference: null,
          message: body.message || 'Flutterwave verification pending.',
        };
      }
      if (body.data?.status === 'successful') {
        return {
          verified: true,
          status: 'VERIFIED',
          providerReference: String(body.data.id ?? reference),
          amountGhs: typeof body.data.amount === 'number' ? body.data.amount : undefined,
          message: 'Payment verified directly with Flutterwave API.',
        };
      }
      return {
        verified: false,
        status: body.data?.status === 'failed' ? 'FAILED' : 'PENDING',
        providerReference: body.data?.id ? String(body.data.id) : null,
        message: `Flutterwave status: ${body.data?.status ?? 'pending'}.`,
      };
    }

    if (provider.code === 'KORA') {
      const secret = process.env.KORA_SECRET_KEY!.trim();
      const res = await fetch(
        `https://api.korapay.com/merchant/api/v1/charges/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(10000),
        }
      );
      const body = (await res.json()) as {
        status?: boolean;
        message?: string;
        data?: { status?: string; amount?: number; reference?: string };
      };
      if (!res.ok || !body.status) {
        return {
          verified: false,
          status: 'PENDING',
          providerReference: null,
          message: body.message || 'Kora verification pending.',
        };
      }
      if (body.data?.status === 'success') {
        return {
          verified: true,
          status: 'VERIFIED',
          providerReference: body.data.reference ?? reference,
          amountGhs: typeof body.data.amount === 'number' ? body.data.amount : undefined,
          message: 'Payment verified directly with Kora API.',
        };
      }
      return {
        verified: false,
        status: body.data?.status === 'failed' ? 'FAILED' : 'PENDING',
        providerReference: body.data?.reference ?? null,
        message: `Kora status: ${body.data?.status ?? 'pending'}.`,
      };
    }

    return {
      verified: false,
      status: 'PENDING',
      providerReference: null,
      message: `${provider.name} confirms transactions via signed webhook callback. Awaiting provider webhook.`,
    };
  } catch (err) {
    console.error(`Provider verification error (${provider.code}):`, err);
    return {
      verified: false,
      status: 'PENDING',
      providerReference: null,
      message: `Unable to reach ${provider.name} verification endpoint. Please retry shortly.`,
    };
  }
}

function safeEqualHex(expected: string, actual: string): boolean {
  try {
    const a = Buffer.from(expected.toLowerCase(), 'utf8');
    const b = Buffer.from(actual.toLowerCase(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyWebhookSignature(
  providerCode: PaymentProviderCode,
  rawBody: string,
  headers: Record<string, string | string[] | undefined>
): boolean {
  const getHeader = (name: string) => {
    const val = headers[name.toLowerCase()];
    return Array.isArray(val) ? val[0] ?? '' : val ?? '';
  };

  if (providerCode === 'PAYSTACK') {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    const signature = getHeader('x-paystack-signature');
    if (!secret || !signature) return false;
    const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
    return safeEqualHex(expected, signature);
  }

  if (providerCode === 'FLUTTERWAVE') {
    const secretHash = process.env.FLUTTERWAVE_SECRET_HASH?.trim();
    const signature = getHeader('verif-hash');
    if (!secretHash || !signature) return false;
    return safeEqualHex(secretHash, signature);
  }

  if (providerCode === 'KORA') {
    const secret = process.env.KORA_SECRET_KEY?.trim();
    const signature = getHeader('x-korapay-signature');
    if (!secret || !signature) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return safeEqualHex(expected, signature);
  }

  // Official MarkupPay Webhook Verification (https://docs.markuppay.com/):
  // X-MarkupPay-Signature = lowercase hex HMAC-SHA256(whsec_..., "{timestamp}.{raw_body}")
  // Reject if timestamp is older than 5 minutes (300s).
  if (providerCode === 'MARKUP_PAY') {
    const signingSecret = (
      process.env.MARKUP_PAY_WEBHOOK_SECRET ||
      process.env.MARKUPPAY_WEBHOOK_SECRET ||
      ''
    ).trim();
    const timestamp = getHeader('x-markuppay-timestamp').trim();
    const rawSig = getHeader('x-markuppay-signature').trim();
    const signature = rawSig.replace(/^(v1=|sha256=)/i, '').trim();
    if (!signingSecret || !timestamp || !signature) return false;
    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) >= 300) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', signingSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');
    return safeEqualHex(expected, signature);
  }

  // Generic provider secret check when configured
  const genericSecretMap: Partial<Record<PaymentProviderCode, string | undefined>> = {
    HUBTEL: process.env.HUBTEL_CLIENT_SECRET?.trim(),
    EXPRESSPAY: process.env.EXPRESSPAY_API_KEY?.trim(),
    PAYSWITCH: process.env.PAYSWITCH_API_KEY?.trim(),
    BLUEPAY: process.env.BLUEPAY_SECRET_KEY?.trim(),
    MTN_MOMO: process.env.MTN_MOMO_API_KEY?.trim(),
    TELECEL_CASH: process.env.TELECEL_CASH_API_KEY?.trim(),
    AIRTELTIGO_MONEY: process.env.AIRTELTIGO_API_KEY?.trim(),
  };

  const secret = genericSecretMap[providerCode];
  const signature = getHeader('x-webhook-signature') || getHeader('x-signature');
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}
