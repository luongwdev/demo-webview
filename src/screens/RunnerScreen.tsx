import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import CertFlowWebviewModal from '../CertFlowWebviewModal';
import { Button, Card, CopyableValue, Field, Pill, Segmented, text } from '../components/ui';
import { FlowRunner } from '../flow/runner';
import { FlowCtx, FlowLog, Interaction, RunnerSnapshot, StepDef, StepState, StepStatus, Suggestion } from '../flow/types';
import { colors, fonts, radius, Tone, toneColors } from '../theme';
import { CertIssueResultMessage, RegistrationFields } from '../types';

interface Props {
  runner: FlowRunner;
  onBack(): void;
  onSuggestion(s: Suggestion): void;
  onRerun(): void;
  onCertResult(message: CertIssueResultMessage, fields: RegistrationFields): void;
  onAppOrderChange(sessionId: string): void;
}

const STATUS_META: Record<StepStatus, { icon: string; tone: Tone; label: string }> = {
  pending: { icon: '', tone: 'neutral', label: 'Chờ' },
  running: { icon: '▸', tone: 'primary', label: 'Đang chạy' },
  waiting: { icon: '!', tone: 'warn', label: 'Chờ bạn' },
  success: { icon: '✓', tone: 'success', label: 'Xong' },
  warning: { icon: '!', tone: 'warn', label: 'Lưu ý' },
  failed: { icon: '✕', tone: 'danger', label: 'Lỗi' },
  skipped: { icon: '–', tone: 'neutral', label: 'Bỏ qua' },
};

const KIND_LABEL: Record<StepDef['kind'], string> = {
  auto: 'API',
  form: 'Nhập liệu',
  qr: 'QR',
  webview: 'Webview',
  camera: 'Camera',
};

function formatMs(ms?: number): string {
  if (ms === undefined) {
    return '';
  }
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function useElapsed(snap: RunnerSnapshot): string {
  const [now, setNow] = useState(Date.now());
  const active = !!snap.startedAt && !snap.finishedAt;
  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  if (!snap.startedAt) {
    return '0:00';
  }
  const total = Math.max(0, Math.floor(((snap.finishedAt ?? now) - snap.startedAt) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export default function RunnerScreen({ runner, onBack, onSuggestion, onRerun, onCertResult, onAppOrderChange }: Props) {
  const snap = useSyncExternalStore(runner.subscribe, runner.getSnapshot);
  const { scenario, phase, steps, cursor, interaction } = snap;
  const elapsed = useElapsed(snap);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  const [menuStep, setMenuStep] = useState<string | null>(null);
  const [showAllLogs, setShowAllLogs] = useState(false);
  const certResultRef = useRef<CertIssueResultMessage | undefined>(undefined);
  const webviewInteraction = interaction?.kind === 'webview' ? interaction : null;

  useEffect(() => {
    certResultRef.current = undefined;
  }, [webviewInteraction?.id]);

  const busy = phase === 'running' || phase === 'waiting';
  const finished = phase === 'done' || phase === 'stopped';
  const completed = scenario.steps.filter((s) => ['success', 'warning', 'skipped'].includes(steps[s.id].status)).length;
  const current = scenario.steps[cursor];

  const logs = useMemo(
    () => (selectedStep ? snap.logs.filter((l) => l.stepId === selectedStep) : snap.logs).slice(0, showAllLogs ? 400 : 40),
    [snap.logs, selectedStep, showAllLogs]
  );

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={onBack} disabled={busy} hitSlop={10}>
            <Text style={[styles.back, busy && { opacity: 0.35 }]}>‹ Kịch bản</Text>
          </TouchableOpacity>
          <Text style={styles.elapsed}>{elapsed}</Text>
        </View>
        <View style={styles.headerRow}>
          <Text style={styles.title} numberOfLines={1}>
            {scenario.id} · {scenario.name}
          </Text>
          <Text style={styles.counter}>
            {completed}/{scenario.steps.length}
          </Text>
        </View>
        <View style={styles.progress}>
          <View style={[styles.progressFill, { width: `${(completed / scenario.steps.length) * 100}%` }]} />
        </View>
        <View style={styles.headerRow}>
          <Segmented
            value={snap.mode}
            onChange={(m) => runner.setMode(m)}
            options={[
              { value: 'auto', label: 'Tự động' },
              { value: 'step', label: 'Từng bước' },
            ]}
          />
          <PhasePill phase={phase} />
        </View>
      </View>

      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card style={styles.timelineCard}>
          {scenario.steps.map((step, index) => (
            <View key={step.id}>
              <StepRow
                step={step}
                state={steps[step.id]}
                isLast={index === scenario.steps.length - 1}
                isCurrent={index === cursor && !finished}
                selected={selectedStep === step.id}
                breakpoint={snap.breakpoints.includes(step.id)}
                onPress={() => setSelectedStep((s) => (s === step.id ? null : step.id))}
                onLongPress={() => setMenuStep((s) => (s === step.id ? null : step.id))}
              />
              {menuStep === step.id ? (
                <View style={styles.menu}>
                  <Button
                    compact
                    label={snap.breakpoints.includes(step.id) ? 'Bỏ điểm dừng' : 'Dừng trước bước này'}
                    onPress={() => {
                      runner.toggleBreakpoint(step.id);
                      setMenuStep(null);
                    }}
                  />
                  <Button
                    compact
                    label="Chạy lại từ đây"
                    disabled={busy || index > cursor || phase === 'idle'}
                    onPress={() => {
                      runner.restartFrom(step.id);
                      setMenuStep(null);
                    }}
                  />
                </View>
              ) : null}
              {index === cursor && interaction && interaction.kind !== 'webview' ? (
                <InteractionCard interaction={interaction} onRespond={(v) => runner.respond(interaction.id, v)} />
              ) : null}
              {index === cursor && phase === 'failed' && steps[step.id].error ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{steps[step.id].error}</Text>
                </View>
              ) : null}
            </View>
          ))}
          <Text style={styles.timelineHint}>Chạm một bước để lọc log · nhấn giữ để đặt điểm dừng hoặc chạy lại từ bước đó</Text>
        </Card>

        {snap.suggestions.length > 0 ? <SuggestionList suggestions={snap.suggestions} onPick={onSuggestion} /> : null}

        {finished || phase === 'failed' ? <ResultCard ctx={snap.ctx} phase={phase} /> : null}

        <DataCard ctx={snap.ctx} />

        <Card>
          <View style={styles.logHead}>
            <Text style={text.h2}>Log</Text>
            {selectedStep ? (
              <TouchableOpacity onPress={() => setSelectedStep(null)}>
                <Pill label={`${scenario.steps.find((s) => s.id === selectedStep)?.title} ✕`} tone="primary" />
              </TouchableOpacity>
            ) : (
              <Text style={text.small}>{snap.logs.length} dòng</Text>
            )}
          </View>
          {logs.length === 0 ? <Text style={text.muted}>Chưa có log.</Text> : null}
          {logs.map((log) => (
            <LogRow key={log.id} log={log} />
          ))}
          {!showAllLogs && snap.logs.length > 40 ? <Button compact variant="ghost" label="Xem thêm" onPress={() => setShowAllLogs(true)} /> : null}
        </Card>
      </ScrollView>

      <View style={styles.bar}>
        <ControlBar
          phase={phase}
          canSkip={!!current?.optional}
          waitingLabel={interaction?.kind === 'form' ? 'Điền form ở bước hiện tại' : interaction?.kind === 'qr' ? 'Chọn cách mở QR' : 'Đang chờ webview'}
          onStart={() => runner.start()}
          onPause={() => runner.pause()}
          onNext={() => runner.next()}
          onStop={() => runner.stop()}
          onRetry={() => runner.retry()}
          onSkip={() => runner.skip()}
          onRerun={onRerun}
          onBack={onBack}
        />
      </View>

      <CertFlowWebviewModal
        visible={!!webviewInteraction}
        url={webviewInteraction?.url ?? null}
        title={webviewInteraction?.title}
        subtitle={`${scenario.id} · bước ${cursor + 1}/${scenario.steps.length}`}
        onBridgeMessage={(m) => {
          if (m.type !== 'easy-ca:cert-issue-result') {
            runner.log(`Event từ web: ${m.type}`, m, 'info');
          }
          if (m.type === 'easy-ca:order-created') {
            const created = (m.data ?? {}) as { sessionId?: string };
            if (created.sessionId) {
              onAppOrderChange(created.sessionId);
            }
          }
          if (scenario.id === 'S5' && m.type === 'easy-ca:close-webview' && m.data === 'success') {
            onAppOrderChange('');
          }
        }}
        onWebDebug={(kind, payload, href) => runner.log(`[web] ${kind}`, { href, payload }, /error|rejection|warn/.test(kind) ? 'error' : 'info')}
        onCertIssueResult={(m) => {
          certResultRef.current = m;
          runner.log(m.status ? 'Nhận event: cấp CTS thành công' : `Nhận event: cấp CTS thất bại [${m.data?.errorCode ?? '-'}]`, m, m.status ? 'success' : 'error');
          onCertResult(m, snap.ctx.fields);
          if (scenario.id === 'S5' && (m.status || m.data?.errorCode === 'PENDING')) {
            onAppOrderChange('');
          }
        }}
        onClose={(reason, extra) => {
          if (webviewInteraction) {
            runner.log('Đóng webview', reason, 'info');
            runner.respond(webviewInteraction.id, {
              result: certResultRef.current,
              closeReason: reason,
              closeData: extra?.data,
              sessionExpired: !!extra?.sessionExpired,
              expiredSessionId: extra?.sessionId ?? null,
            });
          }
        }}
      />
    </View>
  );
}

function PhasePill({ phase }: { phase: RunnerSnapshot['phase'] }) {
  const map: Record<RunnerSnapshot['phase'], { label: string; tone: Tone }> = {
    idle: { label: 'Sẵn sàng', tone: 'neutral' },
    running: { label: 'Đang chạy', tone: 'primary' },
    waiting: { label: 'Chờ bạn', tone: 'warn' },
    paused: { label: 'Tạm dừng', tone: 'info' },
    failed: { label: 'Lỗi', tone: 'danger' },
    done: { label: 'Hoàn thành', tone: 'success' },
    stopped: { label: 'Đã dừng', tone: 'neutral' },
  };
  return <Pill label={map[phase].label} tone={map[phase].tone} />;
}

function StepRow({
  step,
  state,
  isLast,
  isCurrent,
  selected,
  breakpoint,
  onPress,
  onLongPress,
}: {
  step: StepDef;
  state: StepState;
  isLast: boolean;
  isCurrent: boolean;
  selected: boolean;
  breakpoint: boolean;
  onPress(): void;
  onLongPress(): void;
}) {
  const meta = STATUS_META[state.status];
  const tone = toneColors(meta.tone);
  const done = state.status === 'success' || state.status === 'warning' || state.status === 'skipped';
  return (
    <TouchableOpacity onPress={onPress} onLongPress={onLongPress} activeOpacity={0.7} style={[styles.stepRow, selected && styles.stepSelected]}>
      <View style={styles.rail}>
        <View
          style={[
            styles.dot,
            state.status === 'pending' ? styles.dotPending : { backgroundColor: tone.fg, borderColor: tone.fg },
            isCurrent && state.status === 'pending' && { borderColor: colors.primary },
          ]}
        >
          <Text style={styles.dotText}>{meta.icon}</Text>
        </View>
        {!isLast ? <View style={[styles.line, done && { backgroundColor: colors.success }]} /> : null}
      </View>
      <View style={styles.stepBody}>
        <View style={styles.stepTitleRow}>
          <Text style={[styles.stepTitle, isCurrent && styles.stepTitleCurrent]} numberOfLines={2}>
            {step.title}
          </Text>
          {breakpoint ? <Text style={styles.breakpoint}>● dừng</Text> : null}
          <Text style={styles.stepMs}>{formatMs(state.durationMs)}</Text>
        </View>
        <Text style={styles.stepMeta} numberOfLines={2}>
          {KIND_LABEL[step.kind]}
          {step.optional ? ' · tuỳ chọn' : ''} · {state.note ?? step.description ?? ''}
        </Text>
        {state.status !== 'pending' && state.status !== 'success' ? (
          <View style={styles.statusPill}>
            <Pill label={meta.label} tone={meta.tone} />
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

function InteractionCard({ interaction, onRespond }: { interaction: Interaction; onRespond(value: unknown): void }) {
  if (interaction.kind === 'form') {
    return <FormCard key={interaction.id} interaction={interaction} onSubmit={onRespond} />;
  }
  if (interaction.kind === 'qr') {
    return (
      <View style={styles.interaction}>
        <Text style={styles.interactionTitle}>Mã QR cho khách</Text>
        <Image source={{ uri: interaction.qr.qrImage }} style={styles.qr} resizeMode="contain" />
        <CopyableValue label="URL mở trên app" value={interaction.openUrl} maxLines={2} />
        <Text style={text.small}>Quét bằng máy khác thì app này không nhận được event kết quả.</Text>
        <Button variant="primary" label="Mở trang đăng ký trên máy này" onPress={() => onRespond('open-here')} />
        <Button variant="ghost" label="Đã quét bằng máy khác · kết thúc" onPress={() => onRespond('scanned-elsewhere')} />
      </View>
    );
  }
  return null;
}

function FormCard({ interaction, onSubmit }: { interaction: Extract<Interaction, { kind: 'form' }>; onSubmit(values: RegistrationFields): void }) {
  const [values, setValues] = useState<RegistrationFields>(interaction.values);
  return (
    <View style={styles.interaction}>
      <Text style={styles.interactionTitle}>{interaction.spec.title}</Text>
      {interaction.spec.hint ? <Text style={text.small}>{interaction.spec.hint}</Text> : null}
      {interaction.spec.fields.map((f) => (
        <Field
          key={f.key}
          label={f.label}
          required={f.required}
          value={values[f.key]}
          editable={!f.locked}
          keyboardType={f.keyboardType}
          onChangeText={(v) => setValues((prev) => ({ ...prev, [f.key]: v }))}
        />
      ))}
      <Button variant="primary" label="Xác nhận & tiếp tục" onPress={() => onSubmit(values)} />
    </View>
  );
}

function SuggestionList({ suggestions, onPick }: { suggestions: Suggestion[]; onPick(s: Suggestion): void }) {
  return (
    <Card style={styles.suggestCard}>
      <Text style={text.h2}>Bước tiếp theo</Text>
      {suggestions.map((s) => (
        <TouchableOpacity key={s.label} style={styles.suggestion} onPress={() => onPick(s)} activeOpacity={0.75}>
          <View style={styles.flex}>
            <Text style={styles.suggestionTitle}>{s.label}</Text>
            {s.description ? <Text style={text.small}>{s.description}</Text> : null}
          </View>
          <Text style={styles.suggestionArrow}>›</Text>
        </TouchableOpacity>
      ))}
    </Card>
  );
}

function ResultCard({ ctx, phase }: { ctx: FlowCtx; phase: RunnerSnapshot['phase'] }) {
  const r = ctx.certResult;
  let tone: Tone = 'neutral';
  let headline = phase === 'stopped' ? 'Đã dừng kịch bản' : phase === 'failed' ? 'Kịch bản dừng ở bước lỗi' : 'Kịch bản hoàn thành';
  if (r) {
    tone = r.status ? 'success' : r.data?.errorCode === 'PENDING' ? 'warn' : 'danger';
    headline = r.status ? 'Cấp CTS thành công' : `Cấp CTS ${r.data?.errorCode === 'PENDING' ? 'đang chờ' : 'thất bại'} [${r.data?.errorCode ?? '-'}]`;
  } else if (ctx.openSessionToken) {
    tone = 'success';
    headline = 'Đã mở phiên, nhận token khách hàng';
  } else if (phase === 'done') {
    tone = 'success';
  }
  const c = toneColors(tone);
  return (
    <View style={[styles.result, { backgroundColor: c.bg, borderColor: c.fg }]}>
      <Text style={[styles.resultTitle, { color: c.fg }]}>{headline}</Text>
      {r && !r.status && r.reason ? <Text style={text.body}>{r.reason}</Text> : null}
      {r?.channel ? <Text style={text.small}>Kênh: {r.channel}</Text> : null}
    </View>
  );
}

function DataCard({ ctx }: { ctx: FlowCtx }) {
  const r = ctx.certResult?.data;
  const rows: [string, string | undefined][] = [
    ['sessionId', r?.sessionId],
    ['serial', r?.serial],
    ['credentialID', r?.credentialID],
    ['accessToken (CTS)', r?.accessToken],
    ['certRaw', r?.certRaw],
    ['token khách hàng (open session)', ctx.openSessionToken],
    ['webviewCode', ctx.webviewCode],
    ['URL trang đăng ký', ctx.webviewUrl],
    ['Bearer đại lý', ctx.agentToken],
  ];
  const visible = rows.filter(([, v]) => !!v) as [string, string][];
  if (!visible.length && !ctx.faceImageUri) {
    return null;
  }
  return (
    <Card>
      <Text style={text.h2}>Dữ liệu thu được</Text>
      {ctx.faceImageUri ? <Image source={{ uri: ctx.faceImageUri }} style={styles.face} /> : null}
      {visible.map(([label, value]) => (
        <CopyableValue key={label} label={label} value={value} />
      ))}
      {ctx.openSessionPayload ? (
        <View style={styles.codeBox}>
          <Text style={styles.mono}>{JSON.stringify(ctx.openSessionPayload, null, 2)}</Text>
        </View>
      ) : null}
      {ctx.certResult?.raw ? <CopyableValue label="Event web gửi sang (nguyên văn)" value={ctx.certResult.raw} maxLines={6} /> : null}
    </Card>
  );
}

function LogRow({ log }: { log: FlowLog }) {
  const [open, setOpen] = useState(false);
  const color = log.level === 'success' ? colors.success : log.level === 'error' ? colors.danger : colors.info;
  return (
    <TouchableOpacity onPress={() => setOpen((o) => !o)} activeOpacity={0.7} style={[styles.logRow, { borderLeftColor: color }]}>
      <Text style={styles.logTitle}>
        <Text style={styles.logTime}>{log.time} </Text>
        {log.title}
      </Text>
      {log.detail ? (
        <Text style={styles.logDetail} numberOfLines={open ? undefined : 2} selectable={open}>
          {log.detail}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

function ControlBar(props: {
  phase: RunnerSnapshot['phase'];
  canSkip: boolean;
  waitingLabel: string;
  onStart(): void;
  onPause(): void;
  onNext(): void;
  onStop(): void;
  onRetry(): void;
  onSkip(): void;
  onRerun(): void;
  onBack(): void;
}) {
  switch (props.phase) {
    case 'idle':
      return <Button variant="primary" label="Bắt đầu" onPress={props.onStart} style={styles.flex} />;
    case 'running':
      return (
        <>
          <Button variant="danger" label="Dừng" onPress={props.onStop} />
          <Button label="Tạm dừng" onPress={props.onPause} style={styles.flex} />
          <Button variant="primary" label="Đang chạy" loading onPress={() => undefined} style={styles.flex} />
        </>
      );
    case 'waiting':
      return (
        <>
          <Button variant="danger" label="Dừng" onPress={props.onStop} />
          <View style={styles.waiting}>
            <Text style={styles.waitingText}>{props.waitingLabel}</Text>
          </View>
        </>
      );
    case 'paused':
      return (
        <>
          <Button variant="danger" label="Dừng" onPress={props.onStop} />
          <Button variant="primary" label="Bước tiếp ›" onPress={props.onNext} style={styles.flex} />
        </>
      );
    case 'failed':
      return (
        <>
          <Button variant="danger" label="Dừng" onPress={props.onStop} />
          {props.canSkip ? <Button label="Bỏ qua" onPress={props.onSkip} /> : null}
          <Button variant="primary" label="Chạy lại bước" onPress={props.onRetry} style={styles.flex} />
        </>
      );
    default:
      return (
        <>
          <Button label="Chạy lại kịch bản" onPress={props.onRerun} style={styles.flex} />
          <Button variant="primary" label="Về danh sách" onPress={props.onBack} style={styles.flex} />
        </>
      );
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    paddingTop: 52,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    gap: 8,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  back: { fontFamily: fonts.semibold, fontSize: 15, color: colors.primary },
  elapsed: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
  title: { flex: 1, fontFamily: fonts.bold, fontSize: 18, color: colors.text },
  counter: { fontFamily: fonts.semibold, fontSize: 13, color: colors.muted },
  progress: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 3 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  timelineCard: { gap: 0, paddingVertical: 10 },
  timelineHint: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted, marginTop: 6 },
  stepRow: { flexDirection: 'row', gap: 12, borderRadius: radius.md, paddingHorizontal: 4 },
  stepSelected: { backgroundColor: colors.surfaceAlt },
  rail: { width: 24, alignItems: 'center' },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  dotPending: { borderColor: colors.line, backgroundColor: colors.surface },
  dotText: { color: colors.onPrimary, fontFamily: fonts.bold, fontSize: 12, lineHeight: 14 },
  line: { width: 2, flex: 1, backgroundColor: colors.line, marginTop: 2, minHeight: 12 },
  stepBody: { flex: 1, paddingVertical: 8, gap: 2 },
  stepTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepTitle: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  stepTitleCurrent: { fontFamily: fonts.bold, color: colors.primaryText },
  stepMs: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
  stepMeta: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, lineHeight: 17 },
  statusPill: { marginTop: 4 },
  breakpoint: { fontFamily: fonts.semibold, fontSize: 11, color: colors.danger },
  menu: { flexDirection: 'row', gap: 8, marginLeft: 40, marginBottom: 8, flexWrap: 'wrap' },
  interaction: {
    marginLeft: 40,
    marginBottom: 10,
    padding: 14,
    gap: 10,
    borderRadius: radius.md,
    backgroundColor: colors.warnSoft,
  },
  interactionTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.warn },
  qr: { width: '100%', height: 220, backgroundColor: colors.surface, borderRadius: radius.md },
  errorBox: { marginLeft: 40, marginBottom: 10, padding: 12, borderRadius: radius.md, backgroundColor: colors.dangerSoft },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger, lineHeight: 19 },
  suggestCard: { borderColor: colors.primary, gap: 8 },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
  },
  suggestionTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.primaryText },
  suggestionArrow: { fontFamily: fonts.bold, fontSize: 22, color: colors.primary },
  result: { borderRadius: radius.lg, borderWidth: 1, padding: 16, gap: 6 },
  resultTitle: { fontFamily: fonts.bold, fontSize: 17 },
  face: { width: 120, height: 160, borderRadius: radius.md },
  codeBox: { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, padding: 10 },
  mono: { fontFamily: fonts.mono, fontSize: 11, color: colors.text },
  logHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  logRow: { borderLeftWidth: 3, paddingLeft: 10, paddingVertical: 2, gap: 2 },
  logTitle: { fontFamily: fonts.medium, fontSize: 12, color: colors.text },
  logTime: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
  logDetail: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
  bar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  waiting: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.warnSoft, borderRadius: radius.md },
  waitingText: { fontFamily: fonts.medium, fontSize: 13, color: colors.warn },
});
