import { AppConfig, CertIssueResultMessage, GenQrData, LogEntry, RegistrationFields, ScenarioId, WebviewVersion } from '../types';

export type StepKind = 'auto' | 'form' | 'qr' | 'webview' | 'camera';

export type StepStatus = 'pending' | 'running' | 'waiting' | 'success' | 'warning' | 'failed' | 'skipped';

export type RunPhase = 'idle' | 'running' | 'paused' | 'waiting' | 'failed' | 'done' | 'stopped';

export type RunMode = 'auto' | 'step';

export interface FlowCtx {
  fields: RegistrationFields;
  agentToken?: string;
  appToken?: string;
  webviewCode?: string;
  qr?: GenQrData;
  webviewUrl?: string;
  certResult?: CertIssueResultMessage;
  faceImageUri?: string;
  faceBase64?: string;
  openSessionToken?: string;
  openSessionPayload?: Record<string, unknown>;
}

export interface FormFieldSpec {
  key: keyof RegistrationFields;
  label: string;
  required?: boolean;
  locked?: boolean;
  keyboardType?: 'default' | 'number-pad' | 'phone-pad' | 'email-address';
}

export interface FormSpec {
  title: string;
  hint?: string;
  fields: FormFieldSpec[];
}

export type QrChoice = 'open-here' | 'scanned-elsewhere';

export interface WebviewOutcome {
  result?: CertIssueResultMessage;
  closeReason: string;
  closeData?: unknown;
  sessionExpired?: boolean;
  expiredSessionId?: string | null;
}

export type Interaction =
  | { id: number; kind: 'form'; spec: FormSpec; values: RegistrationFields }
  | { id: number; kind: 'qr'; qr: GenQrData; openUrl: string }
  | { id: number; kind: 'webview'; url: string; title: string };

export interface StepIO {
  log(title: string, detail: unknown, level?: LogEntry['level']): void;
  form(spec: FormSpec, values: RegistrationFields): Promise<RegistrationFields>;
  qr(qr: GenQrData, openUrl: string): Promise<QrChoice>;
  webview(url: string, title: string): Promise<WebviewOutcome>;
}

export interface StepEnv {
  config: AppConfig;
  saveFields(fields: RegistrationFields): void;
  getConfig(): AppConfig;
  setAppSessionId(sessionId: string): void;
}

export interface StepResult {
  patch?: Partial<FlowCtx>;
  note?: string;
  warning?: boolean;
  endFlow?: boolean;
}

export interface StepDef {
  id: string;
  title: string;
  kind: StepKind;
  description?: string;
  optional?: boolean;
  run(ctx: FlowCtx, io: StepIO, env: StepEnv): Promise<StepResult>;
}

export type SuggestionAction =
  | { type: 'scenario'; scenarioId: ScenarioId; prefill?: Partial<RegistrationFields> }
  | { type: 'restart'; stepId: string }
  | { type: 'config' }
  | { type: 'certs' };

export interface Suggestion {
  label: string;
  description?: string;
  action: SuggestionAction;
}

export class StepError extends Error {
  constructor(message: string, public readonly suggestions: Suggestion[] = []) {
    super(message);
  }
}

export interface ScenarioDef {
  id: ScenarioId;
  name: string;
  when: string;
  group: 'register' | 'other';
  webview?: WebviewVersion;
  tags: string[];
  steps: StepDef[];
  blocker(config: AppConfig): string | null;
  initialFields(config: AppConfig, prefill?: Partial<RegistrationFields>): RegistrationFields;
  suggestions(ctx: FlowCtx): Suggestion[];
}

export interface StepState {
  status: StepStatus;
  startedAt?: number;
  durationMs?: number;
  note?: string;
  error?: string;
}

export interface FlowLog extends LogEntry {
  stepId?: string;
}

export interface RunnerSnapshot {
  scenario: ScenarioDef;
  phase: RunPhase;
  mode: RunMode;
  cursor: number;
  steps: Record<string, StepState>;
  ctx: FlowCtx;
  interaction: Interaction | null;
  logs: FlowLog[];
  breakpoints: string[];
  suggestions: Suggestion[];
  startedAt?: number;
  finishedAt?: number;
}
