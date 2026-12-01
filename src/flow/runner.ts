import { AppConfig, LogEntry, RegistrationFields } from '../types';
import {
  FlowCtx,
  FlowLog,
  Interaction,
  QrChoice,
  RunMode,
  RunnerSnapshot,
  ScenarioDef,
  StepDef,
  StepError,
  StepIO,
  StepState,
  WebviewOutcome,
} from './types';

const LOG_LIMIT = 400;

type Listener = () => void;

interface PendingInteraction {
  id: number;
  resolve(value: unknown): void;
  reject(err: Error): void;
}

export interface RunnerHooks {
  getConfig(): AppConfig;
  saveFields(fields: RegistrationFields): void;
  setAppSessionId(sessionId: string): void;
  onFinish(snapshot: RunnerSnapshot): void;
}

let logSeq = 0;

function initialSteps(scenario: ScenarioDef): Record<string, StepState> {
  return Object.fromEntries(scenario.steps.map((s) => [s.id, { status: 'pending' } as StepState]));
}

export class FlowRunner {
  private snap: RunnerSnapshot;
  private listeners = new Set<Listener>();
  private runToken = 0;
  private interactionSeq = 0;
  private pending: PendingInteraction | null = null;
  private pauseRequested = false;

  constructor(scenario: ScenarioDef, private readonly hooks: RunnerHooks, prefill?: Partial<RegistrationFields>, mode: RunMode = 'auto') {
    this.snap = {
      scenario,
      phase: 'idle',
      mode,
      cursor: 0,
      steps: initialSteps(scenario),
      ctx: { fields: scenario.initialFields(hooks.getConfig(), prefill) },
      interaction: null,
      logs: [],
      breakpoints: [],
      suggestions: [],
    };
  }

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snap;

  get currentStep(): StepDef | undefined {
    return this.snap.scenario.steps[this.snap.cursor];
  }

  start() {
    if (this.snap.phase !== 'idle') {
      return;
    }
    this.set({ startedAt: Date.now() });
    this.log(`Bắt đầu ${this.snap.scenario.id} · ${this.snap.scenario.name}`, { mode: this.snap.mode, fields: this.snap.ctx.fields });
    void this.loop();
  }

  next() {
    if (this.snap.phase === 'paused') {
      void this.loop();
    }
  }

  pause() {
    if (this.snap.phase === 'running' || this.snap.phase === 'waiting') {
      this.pauseRequested = true;
      this.log('Sẽ tạm dừng sau khi bước hiện tại xong', null);
    }
  }

  setMode(mode: RunMode) {
    this.set({ mode });
  }

  toggleBreakpoint(stepId: string) {
    const has = this.snap.breakpoints.includes(stepId);
    this.set({ breakpoints: has ? this.snap.breakpoints.filter((id) => id !== stepId) : [...this.snap.breakpoints, stepId] });
  }

  retry() {
    const step = this.currentStep;
    if (this.snap.phase !== 'failed' || !step) {
      return;
    }
    this.setStep(step.id, { status: 'pending', error: undefined, note: undefined });
    this.set({ suggestions: [] });
    void this.loop();
  }

  skip() {
    const step = this.currentStep;
    if (this.snap.phase !== 'failed' || !step?.optional) {
      return;
    }
    this.setStep(step.id, { status: 'skipped' });
    this.set({ cursor: this.snap.cursor + 1, suggestions: [] });
    void this.loop();
  }

  restartFrom(stepId: string) {
    if (this.snap.phase === 'running' || this.snap.phase === 'waiting') {
      return;
    }
    const index = this.snap.scenario.steps.findIndex((s) => s.id === stepId);
    if (index < 0) {
      return;
    }
    const steps = { ...this.snap.steps };
    this.snap.scenario.steps.slice(index).forEach((s) => {
      steps[s.id] = { status: 'pending' };
    });
    this.set({ steps, cursor: index, suggestions: [], finishedAt: undefined, startedAt: this.snap.startedAt ?? Date.now() });
    this.log(`Chạy lại từ bước "${this.snap.scenario.steps[index].title}"`, null);
    void this.loop();
  }

  stop() {
    if (this.snap.phase === 'done' || this.snap.phase === 'stopped' || this.snap.phase === 'idle') {
      return;
    }
    this.runToken += 1;
    const step = this.currentStep;
    if (step && (this.snap.steps[step.id]?.status === 'running' || this.snap.steps[step.id]?.status === 'waiting')) {
      this.setStep(step.id, { status: 'skipped', note: 'Đã dừng giữa chừng' });
    }
    if (this.pending) {
      this.pending.reject(new StepError('Đã dừng kịch bản'));
      this.pending = null;
    }
    this.set({ phase: 'stopped', interaction: null, finishedAt: Date.now() });
    this.log('Đã dừng kịch bản', null, 'error');
    this.hooks.onFinish(this.snap);
  }

  respond(interactionId: number, value: unknown) {
    if (!this.pending || this.pending.id !== interactionId) {
      return;
    }
    const { resolve } = this.pending;
    this.pending = null;
    const step = this.currentStep;
    if (step) {
      this.setStep(step.id, { status: 'running' });
    }
    this.set({ interaction: null, phase: 'running' });
    resolve(value);
  }

  log(title: string, detail: unknown, level: LogEntry['level'] = 'info', stepId: string | undefined = this.currentStep?.id) {
    logSeq += 1;
    const entry: FlowLog = {
      id: `${Date.now()}-${logSeq}`,
      time: new Date().toLocaleTimeString(),
      title,
      detail: detail === null || detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2),
      level,
      stepId,
    };
    this.set({ logs: [entry, ...this.snap.logs].slice(0, LOG_LIMIT) });
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private set(patch: Partial<RunnerSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.emit();
  }

  private setStep(stepId: string, patch: Partial<StepState>) {
    this.set({ steps: { ...this.snap.steps, [stepId]: { ...this.snap.steps[stepId], ...patch } } });
  }

  private ask<T>(step: StepDef, build: (id: number) => Interaction): Promise<T> {
    this.interactionSeq += 1;
    const id = this.interactionSeq;
    return new Promise<T>((resolve, reject) => {
      this.pending = { id, resolve: resolve as (value: unknown) => void, reject };
      this.setStep(step.id, { status: 'waiting' });
      this.set({ interaction: build(id), phase: 'waiting' });
    });
  }

  private io(step: StepDef): StepIO {
    return {
      log: (title, detail, level) => this.log(title, detail, level, step.id),
      form: (spec, values) => this.ask<RegistrationFields>(step, (id) => ({ id, kind: 'form', spec, values })),
      qr: (qr, openUrl) => this.ask<QrChoice>(step, (id) => ({ id, kind: 'qr', qr, openUrl })),
      webview: (url, title) => this.ask<WebviewOutcome>(step, (id) => ({ id, kind: 'webview', url, title })),
    };
  }

  private async loop() {
    this.runToken += 1;
    const token = this.runToken;
    const steps = this.snap.scenario.steps;
    let resumed = true;

    while (this.snap.cursor < steps.length) {
      const step = steps[this.snap.cursor];
      if (!resumed && this.snap.breakpoints.includes(step.id)) {
        this.set({ phase: 'paused' });
        this.log(`Dừng ở điểm dừng trước "${step.title}"`, null, 'info', step.id);
        return;
      }
      if (!resumed && (this.pauseRequested || this.snap.mode === 'step')) {
        this.pauseRequested = false;
        this.set({ phase: 'paused' });
        return;
      }
      resumed = false;

      const startedAt = Date.now();
      this.setStep(step.id, { status: 'running', startedAt, error: undefined, note: undefined });
      this.set({ phase: 'running' });
      try {
        const result = await step.run(this.snap.ctx, this.io(step), {
          config: this.hooks.getConfig(),
          saveFields: this.hooks.saveFields,
          getConfig: () => this.hooks.getConfig(),
          setAppSessionId: this.hooks.setAppSessionId,
        });
        if (token !== this.runToken) {
          return;
        }
        this.set({ ctx: { ...this.snap.ctx, ...(result.patch ?? {}) } });
        this.setStep(step.id, { status: result.warning ? 'warning' : 'success', durationMs: Date.now() - startedAt, note: result.note });
        this.log(`✓ ${step.title}`, result.note ?? null, result.warning ? 'info' : 'success', step.id);
        this.set({ cursor: this.snap.cursor + 1 });
        if (result.endFlow) {
          const rest = { ...this.snap.steps };
          steps.slice(this.snap.cursor).forEach((s) => {
            rest[s.id] = { status: 'skipped', note: 'Không áp dụng cho lựa chọn này' };
          });
          this.set({ steps: rest, cursor: steps.length });
          break;
        }
      } catch (err) {
        if (token !== this.runToken) {
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        this.setStep(step.id, { status: 'failed', durationMs: Date.now() - startedAt, error: message });
        this.set({
          phase: 'failed',
          interaction: null,
          suggestions: err instanceof StepError ? err.suggestions : [],
        });
        this.pending = null;
        this.log(`✕ ${step.title}`, message, 'error', step.id);
        return;
      }
    }

    this.set({
      phase: 'done',
      finishedAt: Date.now(),
      suggestions: this.snap.scenario.suggestions(this.snap.ctx),
    });
    this.log(`Hoàn thành ${this.snap.scenario.id}`, null, 'success', undefined);
    this.hooks.onFinish(this.snap);
  }
}
