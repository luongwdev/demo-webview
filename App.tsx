import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_500Medium } from '@expo-google-fonts/be-vietnam-pro/500Medium';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import { FlowRunner } from './src/flow/runner';
import { findScenario } from './src/flow/scenarios';
import { RunnerSnapshot, Suggestion } from './src/flow/types';
import CertificatesScreen from './src/screens/CertificatesScreen';
import ConfigScreen from './src/screens/ConfigScreen';
import RunnerScreen from './src/screens/RunnerScreen';
import ScenarioList from './src/screens/ScenarioList';
import { decodeJwtPayload } from './src/crypto';
import {
  DEFAULT_CONFIG,
  loadConfig,
  loadCustomerToken,
  loadHistory,
  loadLastSession,
  saveConfig,
  saveCustomerToken,
  saveHistory,
  saveLastSession,
} from './src/storage';
import { colors } from './src/theme';
import { AppConfig, CertIssueResultMessage, CustomerToken, LastSession, RegistrationFields, RunRecord, ScenarioId } from './src/types';

type Screen = 'home' | 'runner' | 'config' | 'certs';

function toCustomerToken(token: string, source: string): CustomerToken {
  let username = '';
  try {
    const sub = decodeJwtPayload(token).sub;
    username = typeof sub === 'string' ? sub : '';
  } catch {
    username = '';
  }
  return { token, username, source, at: new Date().toISOString() };
}

function summarize(snap: RunnerSnapshot): { outcome: RunRecord['outcome']; summary: string } {
  const failed = snap.scenario.steps.find((s) => snap.steps[s.id].status === 'failed');
  if (failed) {
    return { outcome: 'failed', summary: `Lỗi ở "${failed.title}"` };
  }
  if (snap.phase === 'stopped') {
    return { outcome: 'stopped', summary: 'Dừng giữa chừng' };
  }
  const r = snap.ctx.certResult;
  if (r) {
    return { outcome: 'done', summary: r.status ? `CTS ${r.data?.serial ?? ''}`.trim() : `Kết quả ${r.data?.errorCode ?? '-'}` };
  }
  if (snap.ctx.openSessionToken) {
    return { outcome: 'done', summary: 'Nhận token khách hàng' };
  }
  const last = [...snap.scenario.steps].reverse().find((s) => snap.steps[s.id].note);
  return { outcome: 'done', summary: last ? snap.steps[last.id].note ?? '' : 'Hoàn thành' };
}

export default function App() {
  const [fontsLoaded] = useFonts({ BeVietnamPro_400Regular, BeVietnamPro_500Medium, BeVietnamPro_600SemiBold, BeVietnamPro_700Bold });
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState<Screen>('home');
  const [runner, setRunner] = useState<FlowRunner | null>(null);
  const [runKey, setRunKey] = useState(0);
  const [history, setHistory] = useState<RunRecord[]>([]);
  const [lastSession, setLastSession] = useState<LastSession | null>(null);
  const [customerToken, setCustomerToken] = useState<CustomerToken | null>(null);
  const [certsBack, setCertsBack] = useState<Screen>('home');
  const [certsKey, setCertsKey] = useState(0);
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    Promise.all([loadConfig(), loadHistory(), loadLastSession(), loadCustomerToken()]).then(([c, h, s, t]) => {
      setConfig(c);
      setHistory(h);
      setLastSession(s);
      setCustomerToken(t);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) {
      saveConfig(config);
    }
  }, [config, loaded]);

  const updateField = useCallback(<K extends keyof AppConfig>(key: K, value: AppConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  }, []);

  const updateCustomerToken = useCallback((token: CustomerToken) => {
    setCustomerToken(token);
    saveCustomerToken(token);
  }, []);

  const recordRun = useCallback((snap: RunnerSnapshot) => {
    if (snap.ctx.openSessionToken) {
      updateCustomerToken(toCustomerToken(snap.ctx.openSessionToken, `S4 · CCCD ${snap.ctx.fields.cccd}`));
    }
    const { outcome, summary } = summarize(snap);
    const record: RunRecord = {
      id: `${snap.startedAt ?? Date.now()}-${snap.scenario.id}`,
      scenarioId: snap.scenario.id,
      scenarioName: snap.scenario.name,
      startedAt: new Date(snap.startedAt ?? Date.now()).toISOString(),
      durationMs: (snap.finishedAt ?? Date.now()) - (snap.startedAt ?? Date.now()),
      outcome,
      summary,
    };
    setHistory((prev) => {
      const next = [record, ...prev.filter((r) => r.id !== record.id)];
      saveHistory(next);
      return next;
    });
  }, [updateCustomerToken]);

  const startScenario = useCallback(
    (id: ScenarioId, prefill?: Partial<RegistrationFields>) => {
      const next = new FlowRunner(
        findScenario(id),
        {
          getConfig: () => configRef.current,
          saveFields: (fields) =>
            setConfig((prev) => ({
              ...prev,
              registerCccd: fields.cccd,
              registerEmail: fields.email,
              registerPhone: fields.phone,
              sessionId: fields.sessionId || prev.sessionId,
            })),
          setAppSessionId: (sessionId) =>
            setConfig((prev) => ({ ...prev, appSessionId: sessionId, appSessionServiceName: sessionId ? prev.appServiceName.trim() : '' })),
          onFinish: recordRun,
        },
        prefill,
        runner?.getSnapshot().mode ?? 'auto'
      );
      setRunner(next);
      setRunKey((k) => k + 1);
      setScreen('runner');
    },
    [recordRun, runner]
  );

  function leaveRunner() {
    if (runner && runner.getSnapshot().phase !== 'idle') {
      runner.stop();
    }
    setScreen('home');
  }

  function handleCertResult(message: CertIssueResultMessage, fields: RegistrationFields) {
    if (message.status && message.data?.accessToken) {
      updateCustomerToken(toCustomerToken(message.data.accessToken, `Cấp CTS · CCCD ${fields.cccd}`));
    }
    const sessionId = message.data?.sessionId || fields.sessionId;
    if (!sessionId) {
      return;
    }
    const session: LastSession = {
      sessionId,
      fields,
      status: message.status ? 'SUCCESS' : message.data?.errorCode ?? 'API_ERROR',
      at: new Date().toISOString(),
    };
    setLastSession(session);
    saveLastSession(session);
  }

  function openCerts(from: Screen) {
    setCertsBack(from);
    setCertsKey((k) => k + 1);
    setScreen('certs');
  }

  function handleSuggestion(s: Suggestion) {
    if (s.action.type === 'scenario') {
      startScenario(s.action.scenarioId, s.action.prefill);
    } else if (s.action.type === 'certs') {
      openCerts('runner');
    } else if (s.action.type === 'restart') {
      runner?.restartFrom(s.action.stepId);
    } else {
      setScreen('config');
    }
  }

  if (!fontsLoaded || !loaded) {
    return (
      <View style={[styles.flex, styles.center]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="dark" />
      {screen === 'home' ? (
        <ScenarioList
          config={config}
          lastSession={lastSession}
          history={history}
          onStart={startScenario}
          onOpenConfig={() => setScreen('config')}
          onOpenCerts={() => openCerts('home')}
          onChangeWebview={(version) => updateField('webviewVersion', version)}
          hasCustomerToken={!!customerToken}
        />
      ) : null}
      {screen === 'config' ? <ConfigScreen config={config} onChange={updateField} onBack={() => setScreen(runner && runner.getSnapshot().phase === 'failed' ? 'runner' : 'home')} /> : null}
      {screen === 'certs' ? (
        <CertificatesScreen
          key={certsKey}
          config={config}
          customerToken={customerToken}
          onTokenChange={updateCustomerToken}
          onOpenConfig={() => setScreen('config')}
          onBack={() => setScreen(certsBack === 'runner' && runner ? 'runner' : 'home')}
        />
      ) : null}
      {screen === 'runner' && runner ? (
        <RunnerScreen
          key={runKey}
          runner={runner}
          onBack={leaveRunner}
          onSuggestion={handleSuggestion}
          onRerun={() => startScenario(runner.getSnapshot().scenario.id, runner.getSnapshot().ctx.fields)}
          onCertResult={handleCertResult}
          onAppOrderChange={(sessionId) =>
            setConfig((prev) => ({ ...prev, appSessionId: sessionId, appSessionServiceName: sessionId ? prev.appServiceName.trim() : '' }))
          }
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
});
