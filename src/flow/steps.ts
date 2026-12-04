import * as ImagePicker from 'expo-image-picker';
import { appWebviewCode, generateCode, genQr, HttpError, login, normalizeBaseUrl, sendFileForOpenSessionIdWithHmac } from '../api';
import { decodeJwtPayload } from '../crypto';
import { AppConfig, AppWebviewCodeData, BaseApiResponse } from '../types';
import { FlowCtx, FormFieldSpec, StepDef, StepEnv, StepError, StepIO, StepResult } from './types';

const CONFIG_SUGGESTION = { label: 'Mở Cấu hình', action: { type: 'config' as const } };

function apiFailure(name: string, res: BaseApiResponse<unknown>): StepError {
  const hints: Record<string, string> = {
    ACCOUNT_NOT_INTEGRATION_TYPE: 'Tài khoản đại lý phải là loại tích hợp (không phải "Tài khoản thường").',
    API_KEY_NOT_CONFIGURED: 'Tài khoản đại lý chưa được gán apiKey + secretKey.',
    '1327': 'Đại lý có cert_scope CLIENT bắt buộc nhập clientCode (mã quỹ).',
    '1328': 'clientCode chỉ gồm chữ in hoa, số, dấu gạch dưới, dài 3-20 ký tự.',
    '1335': 'clientCode không tồn tại, không phải quỹ, hoặc không thuộc client của tài khoản đại lý.',
  };
  const hint = res.errorCode ? hints[res.errorCode] : undefined;
  return new StepError(
    `${name} thất bại: ${res.msg ?? '-'} (${res.errorCode ?? '-'})${hint ? `\n${hint}` : ''}`,
    hint ? [CONFIG_SUGGESTION] : []
  );
}

async function loginAgent(config: AppConfig, io: StepIO): Promise<string> {
  const res = await login(config.baseUrl, config.agentUsername, config.agentPassword);
  if (res.status !== 1 || !res.data?.token) {
    throw new StepError(`Đăng nhập đại lý thất bại: ${res.msg ?? '-'} (${res.errorCode ?? '-'})`, [CONFIG_SUGGESTION]);
  }
  io.log('Đăng nhập đại lý thành công', { username: config.agentUsername, userId: res.data.userId }, 'success');
  return res.data.token;
}

async function withAgentToken<T>(
  ctx: FlowCtx,
  io: StepIO,
  config: AppConfig,
  call: (token: string) => Promise<T>
): Promise<{ value: T; token: string }> {
  let token = ctx.agentToken ?? (await loginAgent(config, io));
  try {
    return { value: await call(token), token };
  } catch (err) {
    if (err instanceof HttpError && err.status === 401) {
      io.log('Bearer token bị từ chối (401), đăng nhập lại và gọi lại 1 lần', null, 'info');
      token = await loginAgent(config, io);
      return { value: await call(token), token };
    }
    throw err;
  }
}

export function checkEnvStep(needsCamera: boolean): StepDef {
  return {
    id: 'check-env',
    title: 'Kiểm tra môi trường',
    kind: 'auto',
    description: 'Base URL, tài khoản đại lý, https cho camera',
    async run(_ctx, io, { config }): Promise<StepResult> {
      const missing = [
        !config.baseUrl.trim() && 'Base URL',
        !config.agentUsername.trim() && 'username đại lý',
        !config.agentPassword && 'password đại lý',
      ].filter(Boolean);
      if (missing.length) {
        throw new StepError(`Thiếu cấu hình: ${missing.join(', ')}`, [CONFIG_SUGGESTION]);
      }
      const isHttps = /^https:\/\//i.test(config.baseUrl.trim());
      io.log('Môi trường', { baseUrl: config.baseUrl, username: config.agentUsername, https: isHttps });
      if (needsCamera && !isHttps) {
        return {
          warning: true,
          note: 'Base URL đang là http: WebView sẽ không mở được camera ở bước chụp khuôn mặt. Dùng UAT (https) hoặc ngrok.',
        };
      }
      return { note: isHttps ? 'https · camera dùng được' : 'http' };
    },
  };
}

export const loginStep: StepDef = {
  id: 'login',
  title: 'Đăng nhập đại lý',
  kind: 'auto',
  description: 'POST /api/authenticate → Bearer token',
  async run(_ctx, io, { config }) {
    const token = await loginAgent(config, io);
    return { patch: { agentToken: token }, note: `user ${config.agentUsername}` };
  },
};

const CUSTOMER_FIELDS: FormFieldSpec[] = [
  { key: 'cccd', label: 'Số CCCD', required: true, keyboardType: 'number-pad' },
  { key: 'email', label: 'Email', keyboardType: 'email-address' },
  { key: 'phone', label: 'Số điện thoại', keyboardType: 'phone-pad' },
  { key: 'clientCode', label: 'clientCode (mã quỹ, để trống nếu không dùng)' },
];

export function confirmFieldsStep(sessionMode: 'none' | 'required' | 'optional'): StepDef {
  const fields: FormFieldSpec[] =
    sessionMode === 'none'
      ? CUSTOMER_FIELDS
      : [...CUSTOMER_FIELDS, { key: 'sessionId', label: sessionMode === 'required' ? 'sessionId (hồ sơ đang dở)' : 'sessionId (để trống nếu đăng ký mới)', required: sessionMode === 'required' }];
  return {
    id: 'confirm-fields',
    title: 'Thông tin khách hàng',
    kind: 'form',
    description: sessionMode === 'required' ? 'Xác nhận dữ liệu + sessionId cần tiếp tục' : 'Dữ liệu đối tác gửi sang EasyCA',
    async run(ctx, io, env) {
      const values = await io.form(
        {
          title: 'Xác nhận dữ liệu gửi đi',
          hint: sessionMode === 'none' ? 'sessionId để trống → backend coi là đăng ký mới.' : undefined,
          fields,
        },
        ctx.fields
      );
      const cleaned = {
        cccd: values.cccd.trim(),
        email: values.email.trim(),
        phone: values.phone.trim(),
        sessionId: sessionMode === 'none' ? '' : values.sessionId.trim(),
        clientCode: (values.clientCode ?? '').trim().toUpperCase(),
      };
      const missing = fields.filter((f) => f.required && !cleaned[f.key]).map((f) => f.label);
      if (missing.length) {
        throw new StepError(`Chưa nhập: ${missing.join(', ')}`);
      }
      env.saveFields(cleaned);
      return {
        patch: { fields: cleaned },
        note: `CCCD ${cleaned.cccd}${cleaned.clientCode ? ` · quỹ ${cleaned.clientCode}` : ''}${cleaned.sessionId ? ` · session ${cleaned.sessionId.slice(0, 8)}…` : ''}`,
      };
    },
  };
}

function registrationPageUrl(baseUrl: string, encodedCode: string): string {
  return `${normalizeBaseUrl(baseUrl.trim())}/webview/registration/init?code=${encodedCode}`;
}

export const generateCodeStep: StepDef = {
  id: 'generate-code',
  title: 'Sinh mã webview',
  kind: 'auto',
  description: 'POST /api/webview/registration/generate-code',
  async run(ctx, io, { config }) {
    const { value: res, token } = await withAgentToken(ctx, io, config, (t) => generateCode(config.baseUrl, t, ctx.fields));
    if (res.status !== 1 || !res.data) {
      throw apiFailure('generate-code', res);
    }
    const webviewUrl = registrationPageUrl(config.baseUrl, res.data.webviewCode);
    io.log('generate-code thành công', { clientCode: ctx.fields.clientCode || null, webviewCode: res.data.webviewCode, webviewUrl }, 'success');
    return {
      patch: { agentToken: token, webviewCode: res.data.webviewCode, webviewUrl },
      note: ctx.fields.sessionId ? 'Chế độ VERIFICATION (có sessionId)' : 'Chế độ REGISTRATION (đăng ký mới)',
    };
  },
};

function rebaseToConfiguredHost(webviewUrl: string, baseUrl: string): string {
  const match = webviewUrl.match(/^https?:\/\/[^/]+(\/.*)$/i);
  return match ? `${normalizeBaseUrl(baseUrl.trim())}${match[1]}` : webviewUrl;
}

export const genQrStep: StepDef = {
  id: 'gen-qr',
  title: 'Sinh mã QR',
  kind: 'auto',
  description: 'POST /api/webview/registration/gen-qr',
  async run(ctx, io, { config }) {
    const { value: res, token } = await withAgentToken(ctx, io, config, (t) => genQr(config.baseUrl, t, ctx.fields));
    if (res.status !== 1 || !res.data) {
      throw apiFailure('gen-qr', res);
    }
    const openUrl = rebaseToConfiguredHost(res.data.webviewUrl, config.baseUrl);
    io.log('gen-qr thành công', { createdTime: res.data.createdTime, webviewUrlTrongQr: res.data.webviewUrl, moTrenApp: openUrl }, 'success');
    if (openUrl !== res.data.webviewUrl) {
      io.log(
        'URL trong QR trỏ tới ekyc.url của backend, khác Base URL đang cấu hình',
        'App sẽ mở cùng path + code nhưng trên Base URL để chạy đúng môi trường đang test.',
        'info'
      );
    }
    return { patch: { agentToken: token, qr: res.data, webviewUrl: openUrl }, note: `Tạo lúc ${res.data.createdTime}` };
  },
};

export const showQrStep: StepDef = {
  id: 'show-qr',
  title: 'Khách quét QR',
  kind: 'qr',
  description: 'Mở trang đăng ký từ QR trên máy này, hoặc quét bằng máy khác',
  async run(ctx, io) {
    if (!ctx.qr || !ctx.webviewUrl) {
      throw new StepError('Chưa có QR, hãy chạy bước "Sinh mã QR" trước');
    }
    const choice = await io.qr(ctx.qr, ctx.webviewUrl);
    if (choice === 'scanned-elsewhere') {
      return {
        endFlow: true,
        warning: true,
        note: 'Đã quét bằng máy khác: app này không nhận được event kết quả, xem kết quả trên máy đã quét.',
      };
    }
    return { note: 'Mở trang đăng ký trên máy này' };
  },
};

export function certWebviewStep(restartStepId: string, newWebview = false): StepDef {
  return {
    id: 'cert-webview',
    title: newWebview ? 'Đăng ký CTS trên webview mới' : 'Đăng ký CTS trên webview',
    kind: 'webview',
    description: newWebview
      ? 'MST + ĐKKD + thông tin → VNeID → khuôn mặt → ký → NĐDPL (nếu cần) → thanh toán (bắt buộc) → cấp CTS, tự đóng'
      : 'Điền thông tin → xác thực → khuôn mặt → ký, chờ easy-ca:cert-issue-result',
    async run(ctx, io, env) {
      if (!ctx.webviewUrl) {
        throw new StepError('Chưa có URL trang đăng ký');
      }
      let url = ctx.webviewUrl;
      let token = ctx.appToken;
      let outcome = await io.webview(url, newWebview ? 'Đăng ký CTS · webview mới' : 'Đăng ký CTS');
      for (let reopen = 1; newWebview && outcome.sessionExpired && reopen <= MAX_SESSION_EXPIRED_REOPEN; reopen++) {
        const sessionId = outcome.expiredSessionId || env.getConfig().appSessionId.trim() || undefined;
        io.log(`Token webview hết hạn (easy-ca:session-expired), xin mã mới và mở lại · lần ${reopen}`, { sessionId: sessionId ?? null }, 'info');
        if (sessionId) {
          env.setAppSessionId(sessionId);
        }
        const opened = await requestAppWebview(io, env, token, sessionId);
        token = opened.token;
        url = opened.webviewUrl;
        outcome = await io.webview(url, 'Đăng ký CTS · webview mới');
      }
      const result = outcome.result;
      if (!result && newWebview && outcome.closeData === 'success') {
        return { note: 'Đã cấp CTS, webview tự đóng (không có accessToken: người dùng đăng nhập bằng tài khoản trong email).' };
      }
      if (!result && newWebview) {
        return {
          warning: true,
          note: `Đóng webview khi chưa xong (${outcome.closeReason}). Đơn được giữ, chạy lại S5 để webview mở tiếp đúng bước (chờ NĐDPL, thanh toán…).`,
        };
      }
      if (!result) {
        throw new StepError(`Webview đã đóng mà chưa nhận event kết quả (${outcome.closeReason}). Bấm "Chạy lại bước" để mở lại.`);
      }
      if (result.status) {
        return { patch: { certResult: result }, note: `Cấp CTS thành công · serial ${result.data?.serial ?? '-'}` };
      }
      const code = result.data?.errorCode;
      if (code === 'PENDING') {
        return {
          patch: { certResult: result },
          warning: true,
          note: newWebview
            ? 'PENDING: đã thanh toán, hồ sơ chờ duyệt; CTS gửi qua email. App đã xoá sessionId.'
            : 'PENDING: người dùng đóng khi CTS đang cấp, có thể tiếp tục hồ sơ bằng sessionId.',
        };
      }
      if (code === 'SESSION_EXPIRED' || code === 'MISSING_SESSION') {
        throw new StepError(`Cấp CTS thất bại [${code}] ${result.reason ?? ''}`, [
          { label: 'Sinh mã mới rồi chạy lại', description: 'Mã webview cũ đã hết hạn', action: { type: 'restart', stepId: restartStepId } },
        ]);
      }
      throw new StepError(`Cấp CTS thất bại [${code ?? '-'}] ${result.reason ?? ''}`);
    },
  };
}

export const checkAppEnvStep: StepDef = {
  id: 'check-app-env',
  title: 'Kiểm tra môi trường',
  kind: 'auto',
  description: 'Base URL, tài khoản app EasyCA của người đăng ký, https cho camera',
  async run(_ctx, io, { config }): Promise<StepResult> {
    const missing = [
      !config.baseUrl.trim() && 'Base URL',
      !config.appUsername.trim() && 'username app EasyCA',
      !config.appPassword && 'password app EasyCA',
    ].filter(Boolean);
    if (missing.length) {
      throw new StepError(`Thiếu cấu hình: ${missing.join(', ')}`, [CONFIG_SUGGESTION]);
    }
    const isHttps = /^https:\/\//i.test(config.baseUrl.trim());
    io.log('Môi trường', { baseUrl: config.baseUrl, username: config.appUsername, https: isHttps });
    if (!isHttps) {
      return { warning: true, note: 'Base URL đang là http: WebView sẽ không mở được camera ở bước chụp khuôn mặt.' };
    }
    return { note: 'https · camera dùng được' };
  },
};

async function loginAppUser(config: AppConfig, io: StepIO): Promise<string> {
  const res = await login(config.baseUrl, config.appUsername, config.appPassword);
  if (res.status !== 1 || !res.data?.token) {
    throw new StepError(`Đăng nhập tài khoản app thất bại: ${res.msg ?? '-'} (${res.errorCode ?? '-'})`, [CONFIG_SUGGESTION]);
  }
  io.log('Đăng nhập tài khoản app thành công', { username: config.appUsername, userId: res.data.userId }, 'success');
  return res.data.token;
}

export const loginAppUserStep: StepDef = {
  id: 'login-app',
  title: 'Đăng nhập tài khoản app',
  kind: 'auto',
  description: 'POST /api/authenticate bằng tài khoản EasyCA của người đăng ký (có CCCD)',
  async run(_ctx, io, { config }) {
    const token = await loginAppUser(config, io);
    return { patch: { appToken: token }, note: `user ${config.appUsername}` };
  },
};

const APP_ORDER_NOT_OPEN = '4122';
const MAX_SESSION_EXPIRED_REOPEN = 3;

async function requestAppWebview(
  io: StepIO,
  env: StepEnv,
  token: string | undefined,
  sessionId: string | undefined
): Promise<{ token: string; code: string; webviewUrl: string; expiresIn: number }> {
  const config = env.getConfig();
  let current = token ?? (await loginAppUser(config, io));
  io.log(sessionId ? `Mở lại đơn dở ${sessionId}` : `Đơn mới, gói ${config.appServiceName}`, null, 'info');
  let res: BaseApiResponse<AppWebviewCodeData>;
  try {
    res = await appWebviewCode(config.baseUrl, current, config.appServiceName.trim(), sessionId);
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 401) {
      throw err;
    }
    io.log('Bearer token bị từ chối (401), đăng nhập lại và gọi lại 1 lần', null, 'info');
    current = await loginAppUser(config, io);
    res = await appWebviewCode(config.baseUrl, current, config.appServiceName.trim(), sessionId);
  }
  if (res.status !== 1 && sessionId && res.errorCode === APP_ORDER_NOT_OPEN) {
    io.log('Đơn đã xong / bị từ chối / quá hạn (4122): xoá sessionId, tạo đơn mới', res, 'info');
    env.setAppSessionId('');
    return requestAppWebview(io, env, current, undefined);
  }
  if (res.status !== 1 || !res.data) {
    throw apiFailure('webview-code', res);
  }
  const params = [
    config.vneidReturnScheme.trim() && `returnScheme=${encodeURIComponent(config.vneidReturnScheme.trim())}`,
    config.vneidReturnPackage.trim() && `returnPackage=${encodeURIComponent(config.vneidReturnPackage.trim())}`,
  ].filter(Boolean);
  const base = rebaseToConfiguredHost(res.data.webviewUrl, config.baseUrl);
  const webviewUrl = params.length ? `${base}&${params.join('&')}` : base;
  io.log('webview-code thành công', { expiresIn: res.data.expiresIn, webviewUrlTuBackend: res.data.webviewUrl, moTrenApp: webviewUrl }, 'success');
  return { token: current, code: res.data.code, webviewUrl, expiresIn: res.data.expiresIn };
}

export const appWebviewCodeStep: StepDef = {
  id: 'app-webview-code',
  title: 'Xin mã mở webview mới',
  kind: 'auto',
  description:
    'Không có nút "Tiếp tục đơn": bật gửi lại sessionId và đã lưu sessionId của đúng gói đang chọn thì POST webview-code?sessionId= (mở lại đúng bước); tắt, gói khác hoặc chưa có thì ?serviceName= tạo đơn mới; 4122 thì xoá sessionId, tạo đơn mới',
  async run(ctx, io, env) {
    const config = env.getConfig();
    if (!config.appResumeOrder) {
      io.log(`Cấu hình không gửi lại sessionId: luôn tạo đơn mới với gói ${config.appServiceName}`, null, 'info');
      const fresh = await requestAppWebview(io, env, ctx.appToken, undefined);
      return {
        patch: { appToken: fresh.token, webviewCode: fresh.code, webviewUrl: fresh.webviewUrl },
        note: `Đăng ký mới (không gửi sessionId) · mã sống ${fresh.expiresIn}s, dùng 1 lần`,
      };
    }
    const stored = config.appSessionId.trim();
    const storedService = (config.appSessionServiceName ?? '').trim();
    const samePackage = !storedService || storedService === config.appServiceName.trim();
    if (stored && !samePackage) {
      io.log(`sessionId đang lưu thuộc gói ${storedService}, gói đang chọn ${config.appServiceName}: tạo đơn mới, ghi đè sessionId`, null, 'info');
    }
    const sessionId = stored && samePackage ? stored : undefined;
    const opened = await requestAppWebview(io, env, ctx.appToken, sessionId);
    return { patch: { appToken: opened.token, webviewCode: opened.code, webviewUrl: opened.webviewUrl }, note: `Mã sống ${opened.expiresIn}s, dùng 1 lần` };
  },
};

export const checkHmacStep: StepDef = {
  id: 'check-hmac',
  title: 'Kiểm tra cấu hình HMAC v2',
  kind: 'auto',
  description: 'Base URL, apiKey, secretKey của server test',
  async run(_ctx, io, { config }) {
    const missing = [
      !config.testBaseUrl.trim() && 'Base URL server test',
      !config.testApiKey.trim() && 'apiKey',
      !config.testSecretKey.trim() && 'secretKey',
    ].filter(Boolean);
    if (missing.length) {
      throw new StepError(`Thiếu cấu hình HMAC: ${missing.join(', ')}`, [CONFIG_SUGGESTION]);
    }
    io.log('Server test', { testBaseUrl: config.testBaseUrl, apiKey: `${config.testApiKey.slice(0, 8)}…` });
    return { note: config.testBaseUrl };
  },
};

export const confirmCccdStep: StepDef = {
  id: 'confirm-cccd',
  title: 'Xác nhận CCCD',
  kind: 'form',
  description: 'CCCD của khách đã có chứng thư',
  async run(ctx, io, env) {
    const values = await io.form({ title: 'CCCD dùng để mở phiên', fields: [{ key: 'cccd', label: 'Số CCCD', required: true, keyboardType: 'number-pad' }] }, ctx.fields);
    const cccd = values.cccd.trim();
    if (!cccd) {
      throw new StepError('Chưa nhập CCCD');
    }
    const fields = { ...ctx.fields, cccd };
    env.saveFields(fields);
    return { patch: { fields }, note: `CCCD ${cccd}` };
  },
};

export const captureFaceStep: StepDef = {
  id: 'capture-face',
  title: 'Chụp khuôn mặt',
  kind: 'camera',
  description: 'Camera trước của điện thoại',
  async run() {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      throw new StepError('Chưa cấp quyền camera cho app');
    }
    const picked = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      cameraType: ImagePicker.CameraType.front,
      base64: true,
      quality: 0.6,
    });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset?.base64) {
      throw new StepError('Đã huỷ chụp ảnh. Bấm "Chạy lại bước" để chụp lại.');
    }
    return { patch: { faceImageUri: asset.uri, faceBase64: asset.base64 }, note: `${Math.round(asset.base64.length / 1024)} KB base64` };
  },
};

export const sendFaceStep: StepDef = {
  id: 'send-face',
  title: 'Gửi ảnh mở phiên (HMAC v2)',
  kind: 'auto',
  description: 'POST /api/face-matching-data/send-file-for-open-session-id',
  async run(ctx, io, { config }) {
    if (!ctx.faceBase64) {
      throw new StepError('Chưa có ảnh khuôn mặt');
    }
    const res = await sendFileForOpenSessionIdWithHmac(config.testBaseUrl, config.testApiKey, config.testSecretKey, ctx.fields.cccd, ctx.faceBase64);
    if (res.status !== 1 || !res.data) {
      throw apiFailure('send-file-for-open-session-id', res);
    }
    let payload: Record<string, unknown> | undefined;
    try {
      payload = decodeJwtPayload(res.data);
      io.log('Payload token khách hàng', payload, 'info');
    } catch (err) {
      io.log('Không decode được token', err instanceof Error ? err.message : String(err), 'error');
    }
    return { patch: { openSessionToken: res.data, openSessionPayload: payload }, note: 'Nhận token khách hàng' };
  },
};
