import { AppConfig, RegistrationFields, ScenarioId } from '../types';
import {
  appWebviewCodeStep,
  captureFaceStep,
  certWebviewStep,
  checkAppEnvStep,
  checkEnvStep,
  checkHmacStep,
  confirmCccdStep,
  confirmFieldsStep,
  generateCodeStep,
  genQrStep,
  loginAppUserStep,
  loginStep,
  sendFaceStep,
  showQrStep,
} from './steps';
import { FlowCtx, ScenarioDef, Suggestion } from './types';

function configFields(config: AppConfig): RegistrationFields {
  return {
    email: config.registerEmail,
    cccd: config.registerCccd,
    phone: config.registerPhone,
    sessionId: config.sessionId,
    clientCode: config.registerClientCode ?? '',
  };
}

function agentBlocker(config: AppConfig): string | null {
  if (!config.baseUrl.trim()) {
    return 'Chưa nhập Base URL';
  }
  if (!config.agentUsername.trim() || !config.agentPassword) {
    return 'Chưa nhập tài khoản đại lý';
  }
  return null;
}

function afterCertSuggestions(ctx: FlowCtx): Suggestion[] {
  const result = ctx.certResult;
  const list: Suggestion[] = [];
  if (result?.status) {
    list.push({
      label: 'Xem chứng thư của khách',
      description: 'Gọi SSA credentials/list bằng accessToken vừa nhận',
      action: { type: 'certs' },
    });
    list.push({
      label: 'S4 · Mở phiên bằng khuôn mặt',
      description: `Dùng CCCD ${ctx.fields.cccd} của lượt này`,
      action: { type: 'scenario', scenarioId: 'S4', prefill: { cccd: ctx.fields.cccd } },
    });
  }
  const sessionId = result?.data?.sessionId ?? ctx.fields.sessionId;
  if (result?.data?.errorCode === 'PENDING' && sessionId) {
    list.push({
      label: 'S2 · Tiếp tục hồ sơ',
      description: `sessionId ${sessionId}`,
      action: { type: 'scenario', scenarioId: 'S2', prefill: { ...ctx.fields, sessionId } },
    });
  }
  return list;
}

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'S1',
    name: 'Đăng ký CTS mới',
    when: 'Khách hàng mới, chưa có hồ sơ. sessionId để trống.',
    group: 'register',
    webview: 'old',
    tags: ['webview', 'cần https'],
    steps: [checkEnvStep(true), loginStep, confirmFieldsStep('none'), generateCodeStep, certWebviewStep('generate-code')],
    blocker: agentBlocker,
    initialFields: (config, prefill) => ({ ...configFields(config), ...prefill, sessionId: '' }),
    suggestions: afterCertSuggestions,
  },
  {
    id: 'S2',
    name: 'Tiếp tục hồ sơ',
    when: 'Đã có sessionId từ lần trước (PENDING, khách thoát giữa chừng).',
    group: 'register',
    webview: 'old',
    tags: ['webview', 'VERIFICATION'],
    steps: [checkEnvStep(true), loginStep, confirmFieldsStep('required'), generateCodeStep, certWebviewStep('generate-code')],
    blocker: agentBlocker,
    initialFields: (config, prefill) => ({ ...configFields(config), ...prefill }),
    suggestions: afterCertSuggestions,
  },
  {
    id: 'S3',
    name: 'Đăng ký qua QR',
    when: 'Khách quét QR tại quầy hoặc trên máy khác thay vì mở từ app đối tác.',
    group: 'register',
    webview: 'old',
    tags: ['QR', 'webview'],
    steps: [checkEnvStep(true), loginStep, confirmFieldsStep('optional'), genQrStep, showQrStep, certWebviewStep('gen-qr')],
    blocker: agentBlocker,
    initialFields: (config, prefill) => ({ ...configFields(config), ...prefill, sessionId: prefill?.sessionId ?? '' }),
    suggestions: afterCertSuggestions,
  },
  {
    id: 'S5',
    name: 'Đăng ký CTS · webview mới',
    when: 'Webview mới cho gói CTS cá nhân thuộc DN và doanh nghiệp (nhập serviceName gói trong Cấu hình). Bắt buộc thanh toán. Không có nút "Tiếp tục đơn": bật "gửi lại sessionId" và chạy lại đúng gói của đơn đang lưu thì webview mở lại ở bước đang làm (chờ NĐDPL, thanh toán…); tắt hoặc gói khác thì luôn tạo đơn mới. Gửi link NĐDPL xong webview hiện popup rồi tự đóng (cancel, giữ sessionId). Token hết hạn thì tự xin mã và mở lại.',
    group: 'register',
    webview: 'new',
    tags: ['webview mới', 'ĐKKD', 'NĐDPL'],
    steps: [checkAppEnvStep, loginAppUserStep, appWebviewCodeStep, certWebviewStep('app-webview-code', true)],
    blocker: (config) =>
      !config.baseUrl.trim()
        ? 'Chưa nhập Base URL'
        : !config.appUsername.trim() || !config.appPassword
          ? 'Chưa nhập tài khoản app'
          : !(config.appServiceName ?? '').trim() && (!config.appResumeOrder || !config.appSessionId.trim())
            ? 'Chưa nhập gói'
            : null,
    initialFields: (config, prefill) => ({ ...configFields(config), ...prefill, sessionId: '' }),
    suggestions: afterCertSuggestions,
  },
  {
    id: 'S4',
    name: 'Mở phiên bằng khuôn mặt',
    when: 'Khách đã có CTS, đối tác cần token khách hàng để ký. Gọi thẳng server test bằng HMAC v2.',
    group: 'other',
    tags: ['camera', 'HMAC v2'],
    steps: [checkHmacStep, confirmCccdStep, captureFaceStep, sendFaceStep],
    blocker: (config) =>
      !config.testBaseUrl.trim() || !config.testApiKey.trim() || !config.testSecretKey.trim() ? 'Thiếu cấu hình HMAC v2' : null,
    initialFields: (config, prefill) => ({ ...configFields(config), ...prefill }),
    suggestions: (ctx) =>
      ctx.openSessionToken
        ? [{ label: 'Xem chứng thư của khách', description: 'Gọi SSA credentials/list bằng token vừa nhận', action: { type: 'certs' } }]
        : [],
  },
];

export function findScenario(id: ScenarioId): ScenarioDef {
  const scenario = SCENARIOS.find((s) => s.id === id);
  if (!scenario) {
    throw new Error(`Không có kịch bản ${id}`);
  }
  return scenario;
}
