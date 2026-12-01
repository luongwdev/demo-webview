import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Card, Pill, Segmented, SectionLabel, text } from '../components/ui';
import { SCENARIOS } from '../flow/scenarios';
import { ScenarioDef } from '../flow/types';
import { colors, fonts, radius } from '../theme';
import { AppConfig, LastSession, RegistrationFields, RunRecord, ScenarioId, WebviewVersion } from '../types';

interface Props {
  config: AppConfig;
  lastSession: LastSession | null;
  history: RunRecord[];
  onStart(id: ScenarioId, prefill?: Partial<RegistrationFields>): void;
  onOpenConfig(): void;
  onOpenCerts(): void;
  onChangeWebview(version: WebviewVersion): void;
  hasCustomerToken: boolean;
}

const WEBVIEW_OPTIONS: { value: WebviewVersion; label: string }[] = [
  { value: 'old', label: 'Webview cũ (V3)' },
  { value: 'new', label: 'Webview mới' },
];

function recommendedId(lastSession: LastSession | null, version: WebviewVersion): ScenarioId {
  if (version === 'new') {
    return 'S5';
  }
  return lastSession?.status === 'PENDING' ? 'S2' : 'S1';
}

function host(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/.*$/, '') || 'chưa cấu hình';
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}

export default function ScenarioList({ config, lastSession, history, onStart, onOpenConfig, onOpenCerts, onChangeWebview, hasCustomerToken }: Props) {
  const version = config.webviewVersion ?? 'old';
  const recommended = recommendedId(lastSession, version);
  const newWebview = version === 'new';

  function prefillFor(s: ScenarioDef): Partial<RegistrationFields> | undefined {
    if (s.id === 'S2' && lastSession?.sessionId) {
      return { ...lastSession.fields, sessionId: lastSession.sessionId };
    }
    return undefined;
  }

  function renderCard(s: ScenarioDef) {
    const blocker = s.blocker(config);
    const isRecommended = !blocker && s.id === recommended;
    return (
      <TouchableOpacity
        key={s.id}
        activeOpacity={0.8}
        onPress={() => (blocker ? onOpenConfig() : onStart(s.id, prefillFor(s)))}
        style={[styles.scenario, isRecommended && styles.scenarioRecommended]}
      >
        <View style={styles.scenarioHead}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{s.id}</Text>
          </View>
          <Text style={styles.scenarioName}>{s.name}</Text>
          {isRecommended ? <Pill label="Gợi ý" tone="primary" /> : null}
          {blocker ? <Pill label={blocker} tone="warn" /> : null}
        </View>
        <Text style={text.muted}>{s.when}</Text>
        {s.id === 'S2' && lastSession?.sessionId ? (
          <Text style={styles.sessionHint} numberOfLines={1}>
            sessionId gần nhất: {lastSession.sessionId} ({lastSession.status})
          </Text>
        ) : null}
        <View style={styles.tags}>
          <Text style={styles.stepCount}>{s.steps.length} bước</Text>
          {s.tags.map((t) => (
            <Text key={t} style={styles.tag}>
              · {t}
            </Text>
          ))}
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={text.title}>{newWebview ? 'Webview mới' : 'Webview V3'}</Text>
        <Text style={text.muted}>
          {newWebview
            ? 'Webview đăng ký mới của app EasyCA: app xin mã 1 lần bằng tài khoản của người đăng ký rồi mở webview.'
            : 'Chọn kịch bản, app sẽ chạy đúng thứ tự từng bước như đối tác tích hợp thật.'}
        </Text>
        <Segmented options={WEBVIEW_OPTIONS} value={version} onChange={onChangeWebview} />
        <TouchableOpacity style={styles.envChip} onPress={onOpenConfig} activeOpacity={0.8}>
          <View style={[styles.envDot, { backgroundColor: /^https:/i.test(config.baseUrl) ? colors.success : colors.warn }]} />
          <Text style={styles.envText} numberOfLines={1}>
            {host(config.baseUrl)} · {(newWebview ? config.appUsername : config.agentUsername) || 'chưa có tài khoản'}
          </Text>
          <Text style={styles.envAction}>Cấu hình</Text>
        </TouchableOpacity>
      </View>

      <SectionLabel>Đăng ký chứng thư số</SectionLabel>
      {SCENARIOS.filter((s) => s.group === 'register' && (s.webview ?? 'old') === version).map(renderCard)}

      <SectionLabel>Khác</SectionLabel>
      {SCENARIOS.filter((s) => s.group === 'other').map(renderCard)}

      <SectionLabel>Tra cứu</SectionLabel>
      <TouchableOpacity activeOpacity={0.8} onPress={onOpenCerts} style={styles.scenario}>
        <View style={styles.scenarioHead}>
          <Text style={styles.scenarioName}>Chứng thư đã đăng ký</Text>
          {hasCustomerToken ? <Pill label="Có token" tone="success" /> : null}
        </View>
        <Text style={text.muted}>Danh sách và chi tiết CTS của khách qua SSA credentials/list, credentials/info.</Text>
      </TouchableOpacity>

      {history.length > 0 ? (
        <>
          <SectionLabel>Lần chạy gần đây</SectionLabel>
          <Card style={styles.historyCard}>
            {history.slice(0, 6).map((h) => (
              <View key={h.id} style={styles.historyRow}>
                <Pill label={h.outcome === 'done' ? 'Xong' : h.outcome === 'failed' ? 'Lỗi' : 'Dừng'} tone={h.outcome === 'done' ? 'success' : h.outcome === 'failed' ? 'danger' : 'neutral'} />
                <View style={styles.flex}>
                  <Text style={styles.historyTitle}>
                    {h.scenarioId} · {h.scenarioName}
                  </Text>
                  <Text style={text.small} numberOfLines={1}>
                    {new Date(h.startedAt).toLocaleString()} · {formatDuration(h.durationMs)} · {h.summary}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingTop: 56, paddingBottom: 40, gap: 12 },
  header: { gap: 6, marginBottom: 4 },
  envChip: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.pill,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  envDot: { width: 8, height: 8, borderRadius: 4 },
  envText: { flex: 1, fontFamily: fonts.medium, fontSize: 13, color: colors.text },
  envAction: { fontFamily: fonts.semibold, fontSize: 13, color: colors.primary },
  scenario: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    gap: 6,
  },
  scenarioRecommended: { borderColor: colors.primary, borderWidth: 2, backgroundColor: '#FBFAFF' },
  scenarioHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  badge: { backgroundColor: colors.primarySoft, borderRadius: radius.sm, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { fontFamily: fonts.bold, fontSize: 12, color: colors.primaryText },
  scenarioName: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text, flexShrink: 1 },
  sessionHint: { fontFamily: fonts.mono, fontSize: 11, color: colors.primaryText },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  stepCount: { fontFamily: fonts.medium, fontSize: 12, color: colors.text },
  tag: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  historyCard: { gap: 12 },
  historyRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  historyTitle: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
});
