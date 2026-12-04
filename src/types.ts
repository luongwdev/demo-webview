export interface RegistrationFields {
  email: string;
  cccd: string;
  phone: string;
  sessionId: string;
  clientCode: string;
}

export interface BaseApiResponse<T> {
  status: number;
  data: T | null;
  msg?: string;
  errorCode?: string;
}

export interface GenerateCodeData {
  webviewCode: string;
}

export interface GenQrData {
  createdTime: string;
  webviewUrl: string;
  qrImage: string;
}

export interface AppWebviewCodeData {
  code: string;
  webviewUrl: string;
  expiresIn: number;
}

export type WebviewVersion = 'old' | 'new';

export interface LoginData {
  userId?: number;
  token: string;
}

export interface AppConfig {
  baseUrl: string;
  ssaBaseUrl: string;
  ssaUsername: string;
  ssaPassword: string;
  agentUsername: string;
  agentPassword: string;
  testBaseUrl: string;
  testApiKey: string;
  testSecretKey: string;
  registerEmail: string;
  registerCccd: string;
  registerPhone: string;
  sessionId: string;
  registerClientCode: string;
  webviewVersion: WebviewVersion;
  appUsername: string;
  appPassword: string;
  vneidReturnScheme: string;
  vneidReturnPackage: string;
  appSessionId: string;
  appSessionServiceName: string;
  appServiceName: string;
  appResumeOrder: boolean;
}

export interface LogEntry {
  id: string;
  time: string;
  title: string;
  detail: string;
  level: 'info' | 'success' | 'error';
}

export interface BridgeMessage {
  type: string;
  channel?: string;
  raw?: string;
  status?: boolean;
  reason?: string;
  data?: unknown;
}

export type CertIssueErrorCode = 'MISSING_SESSION' | 'SESSION_EXPIRED' | 'API_ERROR' | 'NETWORK_ERROR' | 'TIMEOUT' | 'PENDING';

export interface CertIssueResultData {
  sessionId?: string;
  serial?: string;
  credentialID?: string;
  certRaw?: string;
  accessToken?: string;
  errorCode?: CertIssueErrorCode;
}

export interface CertIssueResultMessage extends BridgeMessage {
  status: boolean;
  data?: CertIssueResultData;
}

export type ScenarioId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5';

export interface LastSession {
  sessionId: string;
  fields: RegistrationFields;
  status: 'SUCCESS' | CertIssueErrorCode;
  at: string;
}

export interface RunRecord {
  id: string;
  scenarioId: ScenarioId;
  scenarioName: string;
  startedAt: string;
  durationMs: number;
  outcome: 'done' | 'failed' | 'stopped';
  summary: string;
}

export interface CustomerToken {
  token: string;
  username: string;
  source: string;
  at: string;
}

export interface SsaResponse<T> {
  transactionId?: string;
  requestId?: string;
  data?: T;
  message?: string;
  code?: string;
}

export interface SsaKeyInfo {
  status?: string;
  algo?: string[];
  len?: number;
  curve?: string;
}

export interface SsaCertInfo {
  status?: string;
  certificates?: string[];
  issuerDN?: string;
  serialNumber?: string;
  subjectDN?: string;
  validFrom?: string;
  validTo?: string;
}

export interface SsaAuthInfo {
  mode?: string;
  expression?: string;
  objects?: Record<string, unknown>[];
}

export interface SsaCredentialInfo {
  credentialID: string;
  description?: string;
  key?: SsaKeyInfo;
  cert?: SsaCertInfo;
  auth?: SsaAuthInfo;
  SCAL?: string;
  multisign?: number;
  lang?: string;
}

export interface SsaCredentialsList {
  credentialIDs?: string[];
  credentialInfos?: SsaCredentialInfo[];
  onlyValid?: boolean;
}
