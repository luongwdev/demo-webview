import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Card, Field, SectionLabel, Segmented, text } from '../components/ui';
import { colors, fonts } from '../theme';
import { AppConfig } from '../types';

interface Props {
  config: AppConfig;
  onChange<K extends keyof AppConfig>(key: K, value: AppConfig[K]): void;
  onBack(): void;
}

export default function ConfigScreen({ config, onChange, onBack }: Props) {
  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity onPress={onBack} hitSlop={10}>
        <Text style={styles.back}>‹ Kịch bản</Text>
      </TouchableOpacity>
      <Text style={text.title}>Cấu hình</Text>
      <Text style={text.muted}>Tự lưu trên máy sau mỗi lần sửa.</Text>

      <SectionLabel>Backend đăng ký (S1 – S3)</SectionLabel>
      <Card>
        <Field label="Base URL (FE + API cùng origin)" value={config.baseUrl} onChangeText={(v) => onChange('baseUrl', v)} placeholder="https://uat-…" />
        <Text style={styles.hint}>
          Bước chụp khuôn mặt trong webview cần https (UAT hoặc ngrok). Dùng IP LAN của máy tính, không dùng localhost.
        </Text>
        <Field label="Username đại lý" value={config.agentUsername} onChangeText={(v) => onChange('agentUsername', v)} />
        <Field label="Password đại lý" value={config.agentPassword} onChangeText={(v) => onChange('agentPassword', v)} secureTextEntry />
        <Text style={styles.hint}>Tài khoản phải có apiKey + secretKey và là loại tích hợp (không phải "Tài khoản thường").</Text>
      </Card>

      <SectionLabel>Webview mới (S5)</SectionLabel>
      <Card>
        <Field label="Username tài khoản cố định của app" value={config.appUsername} onChangeText={(v) => onChange('appUsername', v)} />
        <Field label="Password app EasyCA" value={config.appPassword} onChangeText={(v) => onChange('appPassword', v)} secureTextEntry />
        <Text style={styles.hint}>Tài khoản cố định app dùng khi khách bấm Đăng ký ở màn đăng nhập. Cấu hình chụp mặt, thanh toán, tự duyệt lấy theo client của tài khoản này.</Text>
        <Field label="returnScheme VNeID (iOS, không bắt buộc)" value={config.vneidReturnScheme} onChangeText={(v) => onChange('vneidReturnScheme', v)} />
        <Field label="returnPackage VNeID (Android, không bắt buộc)" value={config.vneidReturnPackage} onChangeText={(v) => onChange('vneidReturnPackage', v)} />
        <Field label="serviceName gói đã chọn (gói CTS doanh nghiệp / cá nhân thuộc DN)" value={config.appServiceName ?? ''} onChangeText={(v) => onChange('appServiceName', v)} />
        <Text style={styles.hint}>Giống màn danh sách gói native: chọn gói cá nhân thì app chạy luồng cũ, gói doanh nghiệp thì mở webview với serviceName này.</Text>
        <Text style={styles.label}>Khi chọn gói</Text>
        <Segmented
          options={[
            { value: 'resume', label: 'Gửi lại sessionId' },
            { value: 'new', label: 'Luôn đăng ký mới' },
          ]}
          value={config.appResumeOrder ? 'resume' : 'new'}
          onChange={(v) => onChange('appResumeOrder', v === 'resume')}
        />
        <Text style={styles.hint}>
          {config.appResumeOrder
            ? 'Gửi lại sessionId đang lưu (cùng gói): webview mở lại đúng bước đang làm.'
            : 'Không gửi sessionId: mỗi lần chọn gói đều tạo đơn mới.'}
        </Text>
        <Field label="sessionId đơn dở (tự lưu từ easy-ca:order-created)" value={config.appSessionId} onChangeText={(v) => onChange('appSessionId', v)} />
        <Text style={styles.hint}>Có sessionId và đang bật gửi lại thì S5 mở lại đúng đơn đó. Xoá trống để đăng ký đơn mới.</Text>
      </Card>

      <SectionLabel>SSA (xem chứng thư)</SectionLabel>
      <Card>
        <Field label="Base URL SSA" value={config.ssaBaseUrl} onChangeText={(v) => onChange('ssaBaseUrl', v)} />
        <Field label="Username admin SSA" value={config.ssaUsername} onChangeText={(v) => onChange('ssaUsername', v)} />
        <Field label="Password admin SSA" value={config.ssaPassword} onChangeText={(v) => onChange('ssaPassword', v)} secureTextEntry />
        <Text style={styles.hint}>IP nội bộ: điện thoại phải vào được mạng công ty (WiFi nội bộ hoặc VPN).</Text>
      </Card>

      <SectionLabel>HMAC v2 (S4)</SectionLabel>
      <Card>
        <Field label="Base URL server test" value={config.testBaseUrl} onChangeText={(v) => onChange('testBaseUrl', v)} />
        <Field label="apiKey" value={config.testApiKey} onChangeText={(v) => onChange('testApiKey', v)} />
        <Field label="secretKey" value={config.testSecretKey} onChangeText={(v) => onChange('testSecretKey', v)} secureTextEntry />
      </Card>

      <SectionLabel>Dữ liệu khách hàng mặc định</SectionLabel>
      <Card>
        <Field label="Số CCCD" value={config.registerCccd} onChangeText={(v) => onChange('registerCccd', v)} keyboardType="number-pad" />
        <Field label="Email" value={config.registerEmail} onChangeText={(v) => onChange('registerEmail', v)} keyboardType="email-address" />
        <Field label="Số điện thoại" value={config.registerPhone} onChangeText={(v) => onChange('registerPhone', v)} keyboardType="phone-pad" />
        <Field label="sessionId (S2)" value={config.sessionId} onChangeText={(v) => onChange('sessionId', v)} />
        <Field label="clientCode (mã quỹ)" value={config.registerClientCode} onChangeText={(v) => onChange('registerClientCode', v)} autoCapitalize="characters" />
      </Card>
      <View style={{ height: 24 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingTop: 56, gap: 12 },
  back: { fontFamily: fonts.semibold, fontSize: 15, color: colors.primary },
  label: { fontFamily: fonts.semibold, fontSize: 13, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 12, color: colors.warn, lineHeight: 17 },
});
