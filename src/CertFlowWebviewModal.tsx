import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { BridgeMessage, CertIssueResultMessage } from './types';
import { colors, fonts, radius } from './theme';

export const CERT_ISSUE_RESULT_TYPE = 'easy-ca:cert-issue-result';
export const SEND_CERT_INFO_TYPE = 'easy-ca:send-cert-info';
export const MOBILE_CHANNEL = 'vn.softdreams.easyca/mobile_channel';
export const EXIST_WEBVIEW_TYPE = 'easy-ca:exist-webview';
export const CLOSE_WEBVIEW_TYPE = 'easy-ca:close-webview';
export const BACK_TO_PREVIOUS_SCREEN_TYPE = 'easy-ca:back-to-previous-screen';
export const SHARE_LINK_TYPE = 'easy-ca:share-link';
export const SESSION_EXPIRED_TYPE = 'easy-ca:session-expired';
const EXTERNAL_HOSTS = /^https:\/\/universal\.vneid\.gov\.vn\//i;

const FLUTTER_BRIDGE_SHIM = `
(function () {
  if (window.flutter_inappwebview) { return; }
  window.flutter_inappwebview = {
    callHandler: function (name, message) {
      var payload = typeof message === 'string' ? message : JSON.stringify(message);
      window.ReactNativeWebView.postMessage(JSON.stringify({ __channel: name, payload: payload }));
      return Promise.resolve();
    }
  };
})();
true;
`;

export const WEB_DEBUG_TYPE = '__web-debug';

const WEB_DEBUG_HOOKS = `
(function () {
  if (window.__rnDebugInstalled) { return; }
  window.__rnDebugInstalled = true;
  function send(kind, payload) {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: '${WEB_DEBUG_TYPE}', kind: kind, payload: payload, href: location.href }));
    } catch (e) {}
  }
  function text(args) {
    return Array.prototype.map.call(args, function (a) {
      if (a instanceof Error) { return a.message + ' | ' + (a.stack || ''); }
      if (typeof a === 'object') { try { return JSON.stringify(a).slice(0, 800); } catch (e) { return String(a); } }
      return String(a);
    }).join(' ').slice(0, 1500);
  }
  ['error', 'warn'].forEach(function (level) {
    var original = console[level];
    console[level] = function () { send('console.' + level, text(arguments)); return original.apply(console, arguments); };
  });
  window.addEventListener('error', function (e) { send('js-error', (e.message || '') + ' @ ' + (e.filename || '') + ':' + (e.lineno || '')); });
  window.addEventListener('unhandledrejection', function (e) { send('promise-rejection', text([e.reason])); });
  ['pushState', 'replaceState'].forEach(function (fn) {
    var original = history[fn];
    history[fn] = function (state, title, url) {
      send('route.' + fn, { from: location.pathname + location.search, to: String(url) });
      return original.apply(history, arguments);
    };
  });
  window.addEventListener('popstate', function () { send('route.popstate', location.pathname + location.search); });
  try {
    var setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === window.sessionStorage) {
        send('sessionStorage.set', { key: key, value: String(value).slice(0, 200) });
      }
      return setItem.apply(this, arguments);
    };
  } catch (e) {}
  var open = XMLHttpRequest.prototype.open;
  var sendXhr = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) { this.__dbg = method + ' ' + url; return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var startedAt = Date.now();
    xhr.addEventListener('loadend', function () {
      var body = '';
      try { body = (xhr.responseText || '').slice(0, 400); } catch (e) {}
      send(xhr.status >= 200 && xhr.status < 300 ? 'api' : 'api-error', { call: xhr.__dbg, status: xhr.status, ms: Date.now() - startedAt, body: body });
    });
    return sendXhr.apply(this, arguments);
  };
  send('page-start', location.href);
})();
true;
`;

const SEND_BACK_TO_WEB = `
window.postMessage(JSON.stringify({ type: '${BACK_TO_PREVIOUS_SCREEN_TYPE}' }), window.location.origin);
true;
`;

interface Props {
  visible: boolean;
  url: string | null;
  title?: string;
  subtitle?: string;
  onBridgeMessage: (message: BridgeMessage) => void;
  onWebDebug: (kind: string, payload: unknown, href: string) => void;
  onCertIssueResult: (message: CertIssueResultMessage) => void;
  onClose: (reason: string, extra?: { data?: unknown; sessionExpired?: boolean; sessionId?: string | null }) => void;
}

function parseBridgeMessage(raw: string): { channel: string | null; message: BridgeMessage } | null {
  try {
    let parsed = JSON.parse(raw);
    let channel: string | null = null;
    let payload = raw;
    if (parsed && typeof parsed.__channel === 'string') {
      channel = parsed.__channel;
      payload = parsed.payload;
      parsed = JSON.parse(payload);
    }
    return parsed && typeof parsed.type === 'string' ? { channel, message: { ...parsed, raw: payload } } : null;
  } catch {
    return null;
  }
}

export default function CertFlowWebviewModal({ visible, url, title, subtitle, onBridgeMessage, onWebDebug, onCertIssueResult, onClose }: Props) {
  const webviewRef = useRef<WebView>(null);
  const closedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<CertIssueResultMessage | null>(null);
  const [stats, setStats] = useState({ events: 0, api: 0, apiErrors: 0, lastApi: '' });

  useEffect(() => {
    if (visible) {
      closedRef.current = false;
      setBanner(null);
      setLoading(true);
      setStats({ events: 0, api: 0, apiErrors: 0, lastApi: '' });
    }
  }, [visible]);

  if (!url) {
    return null;
  }

  const close = (reason: string, extra?: { data?: unknown; sessionExpired?: boolean; sessionId?: string | null }) => {
    if (closedRef.current) {
      return;
    }
    closedRef.current = true;
    onClose(reason, extra);
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    const parsed = parseBridgeMessage(event.nativeEvent.data);
    if (!parsed) {
      return;
    }
    const { channel, message } = parsed;
    if (message.type === WEB_DEBUG_TYPE) {
      const debug = message as BridgeMessage & { kind: string; payload: unknown; href: string };
      if (debug.kind === 'api' || debug.kind === 'api-error') {
        const call = String((debug.payload as { call?: string } | null)?.call ?? '').replace(/^\w+\s+/, '').split('?')[0];
        setStats((s) => ({ ...s, api: s.api + 1, apiErrors: s.apiErrors + (debug.kind === 'api-error' ? 1 : 0), lastApi: call }));
      }
      onWebDebug(debug.kind, debug.payload, debug.href);
      return;
    }
    setStats((s) => ({ ...s, events: s.events + 1 }));
    onBridgeMessage({ ...message, channel: channel ?? undefined });
    if (message.type === SEND_CERT_INFO_TYPE) {
      const result: CertIssueResultMessage = {
        type: message.type,
        status: true,
        channel: channel ?? undefined,
        raw: message.raw,
        data: message.data as CertIssueResultMessage['data'],
      };
      setBanner(result);
      onCertIssueResult(result);
    } else if (message.type === CERT_ISSUE_RESULT_TYPE) {
      const result = message as CertIssueResultMessage;
      setBanner(result);
      onCertIssueResult(result);
    } else if (message.type === CLOSE_WEBVIEW_TYPE) {
      if (channel === MOBILE_CHANNEL) {
        close(`nhan ${CLOSE_WEBVIEW_TYPE} (data=${JSON.stringify(message.data ?? null)}) qua kenh ${channel}`, { data: message.data });
      } else {
        onWebDebug('warn: close-webview sai kênh, app không đóng', { channel, data: message.data ?? null }, '');
      }
    } else if (message.type === SESSION_EXPIRED_TYPE) {
      const expired = (message.data ?? {}) as { sessionId?: string | null };
      close(`nhan ${SESSION_EXPIRED_TYPE}`, { sessionExpired: true, sessionId: expired.sessionId ?? null });
    } else if (message.type === EXIST_WEBVIEW_TYPE) {
      onWebDebug('warn: nhận exist-webview của V1, app V3 không đóng', { channel, data: message.data ?? null }, '');
    } else if (message.type === SHARE_LINK_TYPE) {
      const share = (message.data ?? {}) as { url?: string; text?: string };
      if (share.url) {
        Share.share({ message: share.text ? `${share.text}\n${share.url}` : share.url, url: share.url }).catch((e) =>
          onWebDebug('share-error', String(e), share.url ?? '')
        );
      }
    }
  };

  const handleShouldStart = (request: ShouldStartLoadRequest) => {
    const external = EXTERNAL_HOSTS.test(request.url) || !/^(https?|about|data|blob):/i.test(request.url);
    if (!external) {
      return true;
    }
    onWebDebug('mở ngoài app', request.url, request.url);
    Linking.openURL(request.url).catch((e) => onWebDebug('open-url-error', String(e), request.url));
    return false;
  };

  const handleNavigation = (navState: WebViewNavigation) => {
    onWebDebug(`navigation${navState.loading ? ' (loading)' : ''}`, navState.url, navState.url);
    if (navState.url.endsWith('#success') || navState.url.endsWith('#cancel')) {
      onWebDebug('warn: web chỉ đổi hash, app không đóng theo URL', navState.url, navState.url);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => webviewRef.current?.injectJavaScript(SEND_BACK_TO_WEB)}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={styles.flex}>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            <Text style={styles.title}>{title ?? 'Đăng ký CTS'}</Text>
          </View>
          <TouchableOpacity onPress={() => close('người dùng bấm Đóng trên app')} style={styles.closeButton}>
            <Text style={styles.closeText}>Đóng</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.hud} numberOfLines={1}>
          {banner ? 'Đã nhận kết quả · bấm Đóng hoặc chờ web tự đóng' : 'Đang chờ easy-ca:cert-issue-result'} · {stats.events} event · {stats.api} API
          {stats.apiErrors ? ` · ${stats.apiErrors} lỗi` : ''}
          {stats.lastApi ? ` · ${stats.lastApi}` : ''}
        </Text>
      </View>

      {banner && (
        <View style={[styles.banner, banner.status ? styles.bannerSuccess : styles.bannerError]}>
          <Text style={styles.bannerText}>
            {banner.status
              ? `Cấp CTS thành công · serial ${banner.data?.serial ?? '-'} · kênh ${banner.channel ?? '-'}${banner.channel === MOBILE_CHANNEL ? '' : ' (SAI KÊNH)'}`
              : `Cấp CTS thất bại [${banner.data?.errorCode ?? '-'}] ${banner.reason ?? ''}`}
          </Text>
        </View>
      )}

      <View style={styles.flex}>
        <WebView
          ref={webviewRef}
          source={{ uri: url }}
          injectedJavaScriptBeforeContentLoaded={FLUTTER_BRIDGE_SHIM + WEB_DEBUG_HOOKS}
          onMessage={handleMessage}
          onNavigationStateChange={handleNavigation}
          onShouldStartLoadWithRequest={handleShouldStart}
          onLoadEnd={() => setLoading(false)}
          onError={(e) => onWebDebug('load-error', e.nativeEvent, e.nativeEvent.url)}
          onHttpError={(e) => onWebDebug('http-error', { status: e.nativeEvent.statusCode, description: e.nativeEvent.description }, e.nativeEvent.url)}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          webviewDebuggingEnabled
        />
        {loading && (
          <View style={styles.loading}>
            <ActivityIndicator size="large" />
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 10,
    backgroundColor: colors.primarySoft,
    gap: 6,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  subtitle: { fontFamily: fonts.medium, fontSize: 12, color: colors.primaryText },
  title: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  hud: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted },
  closeButton: { paddingVertical: 7, paddingHorizontal: 14, backgroundColor: colors.surface, borderRadius: radius.sm },
  closeText: { fontFamily: fonts.semibold, color: colors.primaryText },
  banner: { paddingHorizontal: 16, paddingVertical: 10 },
  bannerSuccess: { backgroundColor: colors.successSoft },
  bannerError: { backgroundColor: colors.dangerSoft },
  bannerText: { fontFamily: fonts.semibold, color: colors.text, fontSize: 12 },
  loading: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
