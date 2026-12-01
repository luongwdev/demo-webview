import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ssaCredentialInfo, ssaListCredentials, withSsaAdmin } from '../api';
import { Button, Card, CopyableValue, Field, Pill, SectionLabel, Segmented, text } from '../components/ui';
import { decodeJwtPayload } from '../crypto';
import { colors, fonts, radius, Tone } from '../theme';
import { AppConfig, CustomerToken, SsaCredentialInfo } from '../types';

interface Props {
  config: AppConfig;
  customerToken: CustomerToken | null;
  onTokenChange(token: CustomerToken): void;
  onOpenConfig(): void;
  onBack(): void;
}

type Filter = 'all' | 'valid';

type AuthMode = 'admin' | 'customer';

function tokenMeta(token: string): { sub?: string; exp?: number } {
  try {
    const payload = decodeJwtPayload(token.trim());
    return { sub: typeof payload.sub === 'string' ? payload.sub : undefined, exp: typeof payload.exp === 'number' ? payload.exp : undefined };
  } catch {
    return {};
  }
}

function commonName(dn?: string): string | undefined {
  return dn?.match(/(?:^|,\s*)CN=([^,]+)/i)?.[1]?.trim();
}

const CERT_STATES: Record<string, { label: string; tone: Tone }> = {
  initialized: { label: 'Khởi tạo', tone: 'info' },
  active: { label: 'Hoạt động', tone: 'success' },
  revoked: { label: 'Thu hồi', tone: 'danger' },
  renewed: { label: 'Đã gia hạn', tone: 'primary' },
  changed_info: { label: 'Đã thay đổi thông tin', tone: 'neutral' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  expired: { label: 'Hết hạn', tone: 'warn' },
  reissued: { label: 'Đã cấp lại', tone: 'neutral' },
  compensated: { label: 'Đã cấp bù', tone: 'primary' },
};

function StatusPill({ status }: { status?: string }) {
  if (!status) {
    return null;
  }
  const state = CERT_STATES[status.toLowerCase()];
  return <Pill label={state?.label ?? status} tone={state?.tone ?? 'neutral'} />;
}

function formatGeneralizedTime(value?: string): string | undefined {
  const m = value?.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) {
    return value;
  }
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export default function CertificatesScreen({ config, customerToken, onTokenChange, onOpenConfig, onBack }: Props) {
  const [token, setToken] = useState(customerToken?.token ?? '');
  const meta = useMemo(() => tokenMeta(token), [token]);
  const [username, setUsername] = useState(customerToken?.username || meta.sub || config.registerCccd || '');
  const [authMode, setAuthMode] = useState<AuthMode>('admin');
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<SsaCredentialInfo[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SsaCredentialInfo | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    if (meta.sub && !username) {
      setUsername(meta.sub);
    }
  }, [meta.sub, username]);

  const expired = meta.exp ? meta.exp * 1000 < Date.now() : false;
  const expText = meta.exp ? new Date(meta.exp * 1000).toLocaleString() : null;

  function callSsa<T>(fn: (bearer: string) => Promise<T>): Promise<T> {
    if (authMode === 'admin') {
      return withSsaAdmin(config.ssaBaseUrl, config.ssaUsername.trim(), config.ssaPassword, fn);
    }
    return fn(token.trim());
  }

  async function loadList() {
    if (!username.trim()) {
      setError('Cần username khách hàng trên SSA');
      return;
    }
    if (authMode === 'admin' && (!config.ssaUsername.trim() || !config.ssaPassword)) {
      setError('Chưa nhập username/password admin SSA trong Cấu hình');
      return;
    }
    if (authMode === 'customer') {
      if (!token.trim()) {
        setError('Cần token khách hàng');
        return;
      }
      onTokenChange({ token: token.trim(), username: username.trim(), source: customerToken?.token === token.trim() ? customerToken.source : 'Nhập tay', at: new Date().toISOString() });
    }
    setLoading(true);
    setError(null);
    try {
      const data = await callSsa((bearer) => ssaListCredentials(config.ssaBaseUrl, bearer, username.trim(), filter === 'valid'));
      const infos = data.credentialInfos ?? (data.credentialIDs ?? []).map((credentialID) => ({ credentialID }));
      setItems(infos);
    } catch (err) {
      setItems(null);
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  async function openDetail(credentialID: string) {
    setSelectedId(credentialID);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      setDetail(await callSsa((bearer) => ssaCredentialInfo(config.ssaBaseUrl, bearer, credentialID)));
    } catch (err) {
      setDetailError(errorText(err));
    } finally {
      setDetailLoading(false);
    }
  }

  if (selectedId) {
    const fallback = items?.find((i) => i.credentialID === selectedId);
    return (
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <TouchableOpacity onPress={() => setSelectedId(null)} hitSlop={10}>
          <Text style={styles.back}>‹ Danh sách chứng thư</Text>
        </TouchableOpacity>
        <Text style={text.title}>{commonName((detail ?? fallback)?.cert?.subjectDN) ?? 'Chi tiết chứng thư'}</Text>
        <Text style={styles.mono} selectable>
          {selectedId}
        </Text>
        {detailLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} /> : null}
        {detailError ? <ErrorBox message={detailError} onRetry={() => openDetail(selectedId)} /> : null}
        {detail ? <CredentialDetail info={detail} /> : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity onPress={onBack} hitSlop={10}>
        <Text style={styles.back}>‹ Kịch bản</Text>
      </TouchableOpacity>
      <Text style={text.title}>Chứng thư đã đăng ký</Text>
      <Text style={text.muted}>Gọi thẳng SSA credentials/list và credentials/info.</Text>

      <Card>
        <View style={styles.rowBetween}>
          <Text style={text.h2}>Xác thực SSA</Text>
          <Segmented
            value={authMode}
            onChange={setAuthMode}
            options={[
              { value: 'admin', label: 'Admin' },
              { value: 'customer', label: 'Token KH' },
            ]}
          />
        </View>
        {authMode === 'admin' ? (
          <TouchableOpacity onPress={onOpenConfig}>
            <Text style={[styles.tokenMeta, !config.ssaPassword && { color: colors.danger }]}>
              {config.ssaPassword
                ? `Tự đăng nhập SSA bằng tài khoản ${config.ssaUsername}, tra được CTS của mọi khách hàng.`
                : 'Chưa có password admin SSA · bấm để mở Cấu hình'}
            </Text>
          </TouchableOpacity>
        ) : (
          <>
            {customerToken && customerToken.token === token.trim() ? <Pill label={customerToken.source} tone="primary" /> : null}
            <TextInput
              style={styles.tokenInput}
              value={token}
              onChangeText={setToken}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Dán accessToken (từ S1–S3) hoặc token mở phiên (từ S4)"
              placeholderTextColor={colors.muted}
            />
            {token.trim() ? (
              <Text style={[styles.tokenMeta, expired && { color: colors.danger }]}>
                {meta.sub ? `sub: ${meta.sub}` : 'Không đọc được payload JWT'}
                {expText ? ` · hết hạn ${expText}${expired ? ' (ĐÃ HẾT HẠN)' : ''}` : ''}
              </Text>
            ) : null}
          </>
        )}
        <Field label="username khách hàng trên SSA" value={username} onChangeText={setUsername} />
        <View style={styles.rowBetween}>
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Tất cả' },
              { value: 'valid', label: 'Còn hiệu lực' },
            ]}
          />
          <TouchableOpacity onPress={onOpenConfig} style={styles.flexShrink}>
            <Text style={styles.ssaUrl} numberOfLines={1}>
              {config.ssaBaseUrl.replace(/^https?:\/\//, '')}
            </Text>
          </TouchableOpacity>
        </View>
        <Button variant="primary" label="Tải danh sách" loading={loading} onPress={loadList} />
      </Card>

      {error ? <ErrorBox message={error} onRetry={loadList} /> : null}

      {items ? (
        <>
          <SectionLabel>{items.length} chứng thư</SectionLabel>
          {items.length === 0 ? <Text style={text.muted}>Khách hàng này chưa có chứng thư nào{filter === 'valid' ? ' còn hiệu lực' : ''}.</Text> : null}
          {items.map((item) => (
            <CredentialCard key={item.credentialID} info={item} onPress={() => openDetail(item.credentialID)} />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <View style={styles.errorBox}>
      <Text style={styles.errorText}>{message}</Text>
      <Button compact variant="danger" label="Thử lại" onPress={onRetry} style={{ alignSelf: 'flex-start' }} />
    </View>
  );
}

function CredentialCard({ info, onPress }: { info: SsaCredentialInfo; onPress(): void }) {
  const cert = info.cert;
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress} style={styles.credCard}>
      <View style={styles.rowBetween}>
        <Text style={styles.credName} numberOfLines={2}>
          {commonName(cert?.subjectDN) ?? info.description ?? 'Chứng thư'}
        </Text>
        <StatusPill status={cert?.status} />
      </View>
      {cert?.serialNumber ? <Text style={styles.mono}>serial {cert.serialNumber}</Text> : null}
      {cert?.validFrom || cert?.validTo ? (
        <Text style={text.small}>
          {formatGeneralizedTime(cert.validFrom) ?? '?'} → {formatGeneralizedTime(cert.validTo) ?? '?'}
        </Text>
      ) : null}
      <Text style={styles.credId} numberOfLines={1}>
        {info.credentialID}
      </Text>
      {info.key ? (
        <Text style={text.small}>
          Khoá {info.key.algo?.join(', ') ?? '-'}
          {info.key.len ? ` · ${info.key.len} bit` : ''}
          {info.key.status ? ` · ${info.key.status}` : ''}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

function KV({ label, value }: { label: string; value?: string | number | null }) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue} selectable>
        {String(value)}
      </Text>
    </View>
  );
}

function CredentialDetail({ info }: { info: SsaCredentialInfo }) {
  const cert = info.cert;
  return (
    <>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={text.h2}>Chứng thư</Text>
          <StatusPill status={cert?.status} />
        </View>
        <KV label="Chủ thể (subjectDN)" value={cert?.subjectDN} />
        <KV label="Nhà phát hành (issuerDN)" value={cert?.issuerDN} />
        <KV label="Serial" value={cert?.serialNumber} />
        <KV label="Hiệu lực từ" value={formatGeneralizedTime(cert?.validFrom)} />
        <KV label="Hiệu lực đến" value={formatGeneralizedTime(cert?.validTo)} />
        <KV label="Mô tả" value={info.description} />
        <KV label="SCAL" value={info.SCAL} />
        <KV label="multisign" value={info.multisign} />
      </Card>

      {info.key ? (
        <Card>
          <Text style={text.h2}>Khoá</Text>
          <KV label="Trạng thái" value={info.key.status} />
          <KV label="Thuật toán (OID)" value={info.key.algo?.join('\n')} />
          <KV label="Độ dài" value={info.key.len ? `${info.key.len} bit` : undefined} />
          <KV label="Curve" value={info.key.curve} />
        </Card>
      ) : null}

      {info.auth ? (
        <Card>
          <Text style={text.h2}>Xác thực</Text>
          <KV label="Chế độ" value={info.auth.mode} />
          <KV label="Biểu thức" value={info.auth.expression} />
          {info.auth.objects?.length ? (
            <View style={styles.codeBox}>
              <Text style={styles.mono}>{JSON.stringify(info.auth.objects, null, 2)}</Text>
            </View>
          ) : null}
        </Card>
      ) : null}

      {cert?.certificates?.length ? (
        <Card>
          <Text style={text.h2}>Chuỗi chứng thư ({cert.certificates.length})</Text>
          {cert.certificates.map((c, i) => (
            <CopyableValue key={i} label={i === 0 ? 'Chứng thư khách hàng (base64)' : `CA cấp ${i}`} value={c} maxLines={3} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  content: { padding: 16, paddingTop: 56, paddingBottom: 40, gap: 12 },
  back: { fontFamily: fonts.semibold, fontSize: 15, color: colors.primary },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tokenInput: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    padding: 10,
    minHeight: 72,
    maxHeight: 120,
    textAlignVertical: 'top',
  },
  tokenMeta: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  ssaUrl: { fontFamily: fonts.mono, fontSize: 11, color: colors.primary },
  errorBox: { backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: 14, gap: 10 },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger, lineHeight: 19 },
  credCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    padding: 14,
    gap: 4,
  },
  credName: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  credId: { fontFamily: fonts.mono, fontSize: 11, color: colors.primaryText },
  mono: { fontFamily: fonts.mono, fontSize: 11, color: colors.text },
  kv: { gap: 2, paddingVertical: 4, borderTopWidth: 1, borderTopColor: colors.line },
  kvLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
  kvValue: { fontFamily: fonts.regular, fontSize: 13, color: colors.text },
  codeBox: { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, padding: 10 },
});
