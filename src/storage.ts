import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppConfig, CustomerToken, LastSession, RunRecord } from './types';

const STORAGE_KEY = 'demo-webview-config-v1';
const LAST_SESSION_KEY = 'demo-webview-last-session-v1';
const HISTORY_KEY = 'demo-webview-history-v1';
const CUSTOMER_TOKEN_KEY = 'demo-webview-customer-token-v1';
const HISTORY_LIMIT = 20;

export const DEFAULT_CONFIG: AppConfig = {
  baseUrl: 'http://192.168.1.35:8080',
  ssaBaseUrl: 'http://10.100.110.7:8668',
  ssaUsername: 'admin',
  ssaPassword: 'ekyc@2024',
  agentUsername: 'demobvnhi',
  agentPassword: 'Demo@123',
  testBaseUrl: 'http://192.168.1.35:8080',
  testApiKey: 'f97d631287d5038b231d07a09c45ebbecdf5759f49c728e31ac11229ed1a605b',
  testSecretKey: '1',
  registerEmail: 'luonghd@softdreams.vn',
  registerCccd: '025205009758',
  registerPhone: '0392096054',
  sessionId: 'a5b31799-b77a-4373-9144-410aac3fe6dd',
  registerClientCode: '',
  webviewVersion: 'old',
  appUsername: '',
  appPassword: '',
  vneidReturnScheme: '',
  vneidReturnPackage: '',
  appSessionId: '',
  appSessionServiceName: '',
  appServiceName: '',
  appResumeOrder: true,
};

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export async function loadConfig(): Promise<AppConfig> {
  const stored = await readJson<Partial<AppConfig>>(STORAGE_KEY);
  return { ...DEFAULT_CONFIG, ...(stored ?? {}) };
}

export function saveConfig(config: AppConfig): Promise<void> {
  return writeJson(STORAGE_KEY, config);
}

export function loadLastSession(): Promise<LastSession | null> {
  return readJson<LastSession>(LAST_SESSION_KEY);
}

export function saveLastSession(session: LastSession): Promise<void> {
  return writeJson(LAST_SESSION_KEY, session);
}

export async function loadHistory(): Promise<RunRecord[]> {
  return (await readJson<RunRecord[]>(HISTORY_KEY)) ?? [];
}

export function saveHistory(history: RunRecord[]): Promise<void> {
  return writeJson(HISTORY_KEY, history.slice(0, HISTORY_LIMIT));
}

export function loadCustomerToken(): Promise<CustomerToken | null> {
  return readJson<CustomerToken>(CUSTOMER_TOKEN_KEY);
}

export function saveCustomerToken(token: CustomerToken): Promise<void> {
  return writeJson(CUSTOMER_TOKEN_KEY, token);
}
