import * as ExpoCrypto from 'expo-crypto';
import { hmacSha256Hex } from './crypto';
import { AppWebviewCodeData, BaseApiResponse, GenQrData, GenerateCodeData, LoginData, RegistrationFields, SsaCredentialInfo, SsaCredentialsList, SsaResponse } from './types';

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
}

const REQUEST_TIMEOUT_MS = 12000;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        `Không kết nối được tới ${url} sau ${timeoutMs / 1000}s. Kiểm tra: điện thoại và máy tính cùng WiFi, Base URL dùng IP LAN của máy tính (không phải localhost), backend đang chạy, firewall không chặn port.`
      );
    }
    const reason = err instanceof Error ? err.message : String(err);
    const privateHost = /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url);
    throw new Error(
      `Không gọi được ${url}: ${reason}${privateHost ? '\nĐây là IP nội bộ: điện thoại phải vào mạng công ty (WiFi nội bộ/VPN) hoặc dùng tunnel https.' : ''}`
    );
  } finally {
    clearTimeout(timer);
  }
}

async function postJson<T>(
  url: string,
  rawBody: string,
  headers: Record<string, string>,
  timeoutMs?: number
): Promise<BaseApiResponse<T>> {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: rawBody,
    },
    timeoutMs
  );
  const text = await res.text();
  if (res.status === 401) {
    throw new HttpError(401, `HTTP 401 - xác thực thất bại: ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text) as BaseApiResponse<T>;
  } catch {
    throw new HttpError(res.status, `HTTP ${res.status} - response không phải JSON: ${text.slice(0, 300)}`);
  }
}

function registrationBody(fields: RegistrationFields): string {
  const clientCode = fields.clientCode?.trim() || undefined;
  return JSON.stringify({ cccd: fields.cccd, email: fields.email, phone: fields.phone, sessionId: fields.sessionId, clientCode });
}

function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export async function login(baseUrl: string, username: string, password: string): Promise<BaseApiResponse<LoginData>> {
  return postJson<LoginData>(`${normalizeBaseUrl(baseUrl)}/api/authenticate`, JSON.stringify({ username, password }), {});
}

export async function generateCode(baseUrl: string, token: string, fields: RegistrationFields): Promise<BaseApiResponse<GenerateCodeData>> {
  return postJson<GenerateCodeData>(
    `${normalizeBaseUrl(baseUrl)}/api/webview/registration/generate-code`,
    registrationBody(fields),
    bearer(token)
  );
}

export async function appWebviewCode(
  baseUrl: string,
  token: string,
  serviceName: string,
  sessionId?: string
): Promise<BaseApiResponse<AppWebviewCodeData>> {
  const query = sessionId ? `sessionId=${encodeURIComponent(sessionId)}` : `serviceName=${encodeURIComponent(serviceName)}`;
  return postJson<AppWebviewCodeData>(
    `${normalizeBaseUrl(baseUrl)}/api/app-registration/webview-code?${query}`,
    '',
    bearer(token)
  );
}

export async function genQr(baseUrl: string, token: string, fields: RegistrationFields): Promise<BaseApiResponse<GenQrData>> {
  return postJson<GenQrData>(`${normalizeBaseUrl(baseUrl)}/api/webview/registration/gen-qr`, registrationBody(fields), bearer(token));
}

const FACE_MATCHING_TIMEOUT_MS = 60000;

export async function sendFileForOpenSessionIdWithHmac(
  baseUrl: string,
  apiKey: string,
  secretKey: string,
  number: string,
  faceImg: string
): Promise<BaseApiResponse<string>> {
  const path = '/api/face-matching-data/send-file-for-open-session-id';
  const rawBody = JSON.stringify({ faceImg, number });
  const timestamp = vietnamTimestamp(new Date());
  const nonce = ExpoCrypto.randomUUID();
  const dataToSign = ['POST', path, timestamp, nonce, rawBody].join('\n');
  const signature = hmacSha256Hex(dataToSign, secretKey);
  return postJson<string>(
    `${normalizeBaseUrl(baseUrl)}${path}`,
    rawBody,
    { 'X-API-KEY': apiKey, 'X-SIGNATURE': signature, 'X-TIME-STAMP': timestamp, 'X-NONCE': nonce },
    FACE_MATCHING_TIMEOUT_MS
  );
}

export function vietnamTimestamp(date: Date): string {
  const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    vn.getUTCFullYear() +
    pad(vn.getUTCMonth() + 1) +
    pad(vn.getUTCDate()) +
    pad(vn.getUTCHours()) +
    pad(vn.getUTCMinutes()) +
    pad(vn.getUTCSeconds())
  );
}

const SSA_SUCCESS_CODE = '200';

async function ssaPost<T>(baseUrl: string, token: string, path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetchWithTimeout(`${normalizeBaseUrl(baseUrl.trim())}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...body, requestId: ExpoCrypto.randomUUID() }),
  });
  const text = await res.text();
  if (res.status === 401) {
    throw new HttpError(401, 'HTTP 401 - SSA từ chối token (token hết hạn hoặc không phải token khách hàng)');
  }
  let parsed: SsaResponse<T>;
  try {
    parsed = JSON.parse(text) as SsaResponse<T>;
  } catch {
    throw new HttpError(res.status, `HTTP ${res.status} - response không phải JSON: ${text.slice(0, 300)}`);
  }
  if (!res.ok || parsed.code !== SSA_SUCCESS_CODE || parsed.data === undefined) {
    throw new HttpError(res.status, `HTTP ${res.status} · code ${parsed.code ?? '-'} · ${parsed.message || text.slice(0, 300)}`);
  }
  return parsed.data;
}

let ssaAdminCache: { key: string; token: string } | null = null;

export async function ssaLogin(baseUrl: string, username: string, password: string): Promise<string> {
  const res = await fetchWithTimeout(`${normalizeBaseUrl(baseUrl.trim())}/api/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const text = await res.text();
  let parsed: SsaResponse<{ accessToken?: string }>;
  try {
    parsed = JSON.parse(text) as SsaResponse<{ accessToken?: string }>;
  } catch {
    throw new HttpError(res.status, `Đăng nhập SSA: HTTP ${res.status} - response không phải JSON: ${text.slice(0, 300)}`);
  }
  if (parsed.code !== SSA_SUCCESS_CODE || !parsed.data?.accessToken) {
    throw new HttpError(res.status, `Đăng nhập SSA thất bại · code ${parsed.code ?? '-'} · ${parsed.message || text.slice(0, 300)}`);
  }
  return parsed.data.accessToken;
}

export async function withSsaAdmin<T>(
  baseUrl: string,
  username: string,
  password: string,
  call: (token: string) => Promise<T>
): Promise<T> {
  const key = `${normalizeBaseUrl(baseUrl.trim())}|${username}`;
  if (!ssaAdminCache || ssaAdminCache.key !== key) {
    ssaAdminCache = { key, token: await ssaLogin(baseUrl, username, password) };
  }
  try {
    return await call(ssaAdminCache.token);
  } catch (err) {
    if (err instanceof HttpError && err.status === 401) {
      ssaAdminCache = { key, token: await ssaLogin(baseUrl, username, password) };
      return call(ssaAdminCache.token);
    }
    throw err;
  }
}

export function ssaListCredentials(baseUrl: string, token: string, username: string, onlyValid: boolean): Promise<SsaCredentialsList> {
  return ssaPost<SsaCredentialsList>(baseUrl, token, '/api/easyca/v2/credentials/list', {
    username,
    credentialInfo: true,
    certificates: 'none',
    certInfo: true,
    authInfo: false,
    onlyValid,
    lang: 'vi',
  });
}

export function ssaCredentialInfo(baseUrl: string, token: string, credentialID: string): Promise<SsaCredentialInfo> {
  return ssaPost<SsaCredentialInfo>(baseUrl, token, '/api/easyca/v2/credentials/info', {
    credentialID,
    certificates: 'chain',
    certInfo: true,
    authInfo: true,
    lang: 'vi',
  });
}
