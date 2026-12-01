# Demo Webview Registration V3

App React Native (Expo) để test đầu-cuối 4 API webview registration V3 của backend
`ca-registration-record-management-system`, đóng vai "đại lý tích hợp" gọi API từ mobile.

## Chạy trên điện thoại qua Expo Go

1. Backend Spring Boot phải đang chạy và điện thoại + máy tính phải cùng mạng WiFi (backend nghe ở
   `0.0.0.0:8080` mặc định, chỉ cần máy tính không chặn firewall port 8080).
2. Lấy IP LAN của máy chạy backend:
   - Windows: `ipconfig` → tìm `IPv4 Address` (vd `192.168.1.23`).
3. Cài dependency và chạy dev server:

   ```bash
   npm install
   npx expo start
   ```

4. Mở app **Expo Go** trên điện thoại (Android/iOS), scan mã QR hiện ra trong terminal/trình duyệt.
5. Trong app, bấm chip môi trường ở đầu màn hình để mở **Cấu hình**, sửa Base URL thành
   `http://<IP-LAN-may-tinh>:8080` hoặc URL UAT/ngrok (KHÔNG dùng `localhost`/`127.0.0.1` vì đó là loopback
   của điện thoại).
6. Nhập username/password của 1 tài khoản đại lý tích hợp (S1–S3 đăng nhập lấy Bearer token). Tài khoản phải:
   - Đã được gán `apiKey` + `secretKey` (qua `PUT /api/users/edit`).
   - Có `type` khác "Tài khoản thường" (`DEFAULT_ACCOUNT`), nếu không backend trả `ACCOUNT_NOT_INTEGRATION_TYPE`.
7. S4 gọi thẳng server test bằng HMAC v2: nhập Base URL server test + apiKey/secretKey trong cùng màn Cấu hình.

## Kịch bản

App chạy theo kịch bản: chọn kịch bản ở màn hình chính, bấm **Bắt đầu**, app tự chạy đúng thứ tự các bước.
Tất cả kịch bản đăng ký đều mở trang thật `<Base URL>/webview/registration/init?code=...` trong WebView và chờ
event kết quả (FE tự gọi `exchange-token`, app không gọi thay).

| Mã | Kịch bản | Khi nào dùng | Các bước |
|----|----------|--------------|----------|
| S1 | Đăng ký CTS mới | Khách mới, sessionId trống | Kiểm tra môi trường → Đăng nhập đại lý → Thông tin KH → generate-code → Webview đăng ký CTS |
| S2 | Tiếp tục hồ sơ | Có sessionId (lần trước PENDING / thoát giữa chừng) | như S1, sessionId bắt buộc (chế độ VERIFICATION) |
| S3 | Đăng ký qua QR | Khách quét QR tại quầy / máy khác | Kiểm tra môi trường → Đăng nhập → Thông tin KH → gen-qr → Hiển thị QR → Webview đăng ký CTS |
| S4 | Mở phiên bằng khuôn mặt | Khách đã có CTS, cần token khách hàng | Kiểm tra HMAC v2 → CCCD → Chụp mặt → send-file-for-open-session-id |

S3: URL trong QR trỏ tới `ekyc.url` của backend; app mở cùng path + code nhưng trên Base URL đang cấu hình. Chọn
"Đã quét bằng máy khác" thì kịch bản kết thúc ở đó (app này không nhận được event kết quả).

### Điều khiển

- **Tự động**: chạy liền, chỉ dừng ở bước cần nhập liệu / webview / camera, ở điểm dừng hoặc khi lỗi.
- **Từng bước**: dừng sau mỗi bước, bấm "Bước tiếp" để chạy tiếp. Đổi chế độ được cả khi đang chạy.
- Khi lỗi: "Chạy lại bước" (giữ nguyên dữ liệu các bước trước), "Bỏ qua" nếu bước là tuỳ chọn, hoặc "Dừng".
- Chạm một bước để lọc log của bước đó; nhấn giữ để đặt điểm dừng hoặc chạy lại từ bước đó.
- Bearer token bị 401 thì app tự đăng nhập lại và gọi lại 1 lần.

### Rẽ nhánh theo kết quả

- Cấp CTS thành công → gợi ý S4 với CCCD vừa dùng.
- `PENDING` → gợi ý S2 với sessionId lấy từ event, điền sẵn.
- `SESSION_EXPIRED` / `MISSING_SESSION` → gợi ý sinh mã mới và chạy lại.
- Đóng webview khi chưa có event → bước lỗi, "Chạy lại bước" để mở lại.

## Xem chứng thư đã đăng ký

Màn **Chứng thư đã đăng ký** (mục "Tra cứu" ở màn hình chính, hoặc gợi ý sau khi S1–S4 thành công) gọi SSA
(`Base URL SSA` trong Cấu hình, mặc định `http://10.100.110.7:8668`):

- `POST /api/easyca/v2/credentials/list` `{ username, credentialInfo: true, certificates: "none", certInfo: true, onlyValid, lang, requestId }`
- `POST /api/easyca/v2/credentials/info` `{ credentialID, certificates: "chain", certInfo: true, authInfo: true, lang, requestId }`

Mặc định xác thực bằng **admin SSA**: app gọi `POST /api/authenticate` với username/password admin trong Cấu hình,
cache `data.accessToken` và tự đăng nhập lại khi gặp 401; với token admin tra được CTS theo `username` của mọi khách.
Có thể chuyển sang "Token KH" để dùng `accessToken` của khách (chỉ xem được CTS của chính khách đó). SSA là IP nội bộ nên điện thoại phải ở mạng công ty hoặc VPN.

## Event từ webview

Sau khi ký, webview gọi liên tục `check-cert-for-open-session` và bắn event về app:
`{ type: "easy-ca:cert-issue-result", status, reason, data }`.
- `status: true`: `data` có `sessionId`, `serial`, `credentialID`, `certRaw`, `accessToken`.
- `status: false`: `data.errorCode` là `SESSION_EXPIRED` | `API_ERROR` | `NETWORK_ERROR` | `TIMEOUT` |
  `MISSING_SESSION` | `PENDING` (người dùng tự đóng khi CTS còn đang cấp — chưa chắc là thất bại).

Webview tự đóng khi web gửi `easy-ca:close-webview` qua kênh `vn.softdreams.easyca/mobile_channel`. Nút back
Android được chuyển vào web dưới dạng `easy-ca:back-to-previous-screen`.

Cơ chế: web gửi event qua `window.flutter_inappwebview.callHandler(...)` (dành cho app Flutter). App này
inject một shim trước khi trang load để chuyển lời gọi đó sang `window.ReactNativeWebView.postMessage`,
nên không phải sửa web.

Lưu ý:
- `Base URL` phải là nơi phục vụ **cả FE lẫn API** (FE gọi API cùng origin). Backend chạy local chỉ phục
  vụ FE nếu đã build FE vào backend; nếu không hãy dùng UAT.
- Bước chụp khuôn mặt cần camera, mà WebView chỉ cho dùng camera trên **https**. Qua `http://<IP LAN>`
  sẽ không mở được camera → dùng UAT (https) hoặc ngrok.

## Ghi chú

- Cấu hình, sessionId gần nhất và 20 lần chạy gần nhất được lưu bằng AsyncStorage.
- secretKey chỉ dùng cục bộ để tính chữ ký HMAC-SHA256, không gửi ra ngoài dạng plaintext.
- Code: `src/flow/runner.ts` (bộ chạy), `src/flow/steps.ts` (các bước), `src/flow/scenarios.ts` (kịch bản),
  `src/screens/*` (giao diện), `src/theme.ts` (màu pastel + font Be Vietnam Pro).
