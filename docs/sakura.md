# Rewards OS v6 · Sakura Edition

## Mở giao diện mới

Dùng Node.js từ phiên bản 24. Với bản cài mới, xem [quy trình khởi tạo và sao lưu](admin-operations.md). Sau khi cập nhật mã nguồn và thư viện, chạy `npm run build`. Nếu máy chủ cũ đang xử lý công việc, đợi hoàn tất rồi đóng máy chủ đó. Chạy `npm run admin` hoặc `npm run admin:api` để dùng chung một bộ điều khiển giữa hai cổng.

Mở [Admin trên máy này](http://127.0.0.1:3020). Đăng nhập bằng `ADMIN_TOKEN` hoặc mã cục bộ trong `config/admin-token`. Giữ mã này riêng tư. Để chuyển về giao diện cũ, đặt `ADMIN_CLASSIC=true` rồi khởi động lại Admin.

## Tám khu vực

| Khu vực    | Cách dùng                                                                                                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tổng quan  | Chọn Tùy chỉnh để kéo thẻ, dịch chuyển bằng mũi tên, ẩn hoặc mở rộng thẻ. Nút Mặc định đặt lại bố cục.                                                                                                                                         |
| Tài khoản  | Chuyển giữa thẻ và bảng, tìm hoặc lọc tài khoản rồi mở chi tiết để xem nguồn số dư, thời điểm cập nhật và trạng thái phiên.                                                                                                                    |
| Voucher    | Lọc theo tài khoản và trạng thái. Mã chỉ được tải khi chọn Mở mã. Đóng tab chi tiết hoặc chuyển tab trình duyệt để ẩn mã. Mã tự ẩn sau 60 giây. Khi xóa nhầm, chọn Hoàn tác ngay trên thông báo. Máy chủ chấp nhận khóa một lần trong 15 giây. |
| Phiên chạy | Xem tiến độ xử lý, số thành công và điểm theo tài khoản. Thời gian còn lại ước tính từ trung vị tối đa 10 phiên thành công có cùng số tài khoản, khi có ít nhất 3 phiên. Dùng chế độ tập trung hoặc thu nhỏ để theo dõi khi chuyển trang.      |
| Phân tích  | Chọn khoảng 7, 30 hoặc 90 ngày, xem nguồn điểm và hoạt động từng ngày. Ngày thiếu dữ liệu để trống. Số dư cuối ngày chỉ phản ánh tài khoản có trong lượt được ghi nhận.                                                                        |
| Lịch sử    | Tìm phiên theo tên, mã hoặc ngày. Chọn phiên để xem kết quả từng tài khoản. Xuất dữ liệu đã lọc ở dạng CSV, XLSX hoặc PDF.                                                                                                                     |
| Thông báo  | Xem cảnh báo về phiên, độ mới dữ liệu, hạn sử dụng và kết quả chạy. Dấu đã đọc lưu trong trình duyệt.                                                                                                                                          |
| Cài đặt    | Chọn giao diện tối, sáng, AMOLED hoặc Sakura, màu nhấn, ngôn ngữ, múi giờ, tiền tệ và tỷ giá nhập tay. Xem lại thay đổi trước khi lưu.                                                                                                         |

## Phím tắt và dữ liệu

- **Ctrl + K** tìm nhanh trang, tài khoản và voucher. **Ctrl + B** đóng hoặc mở thanh bên. **Ctrl + Shift + P** ẩn thông tin nhận dạng và nội dung log khi chia sẻ màn hình.
- Giao diện riêng tư chỉ ẩn thông tin hiển thị. Dùng `ADMIN_READ_ONLY=true` để máy chủ từ chối lệnh ghi, chạy tác vụ và mở mã. Kiểm tra tệp xuất trước khi chia sẻ.
- Mỗi lần thoát phiên do Admin theo dõi, máy chủ có quyền ghi cập nhật `config/dashboard-history.json` trong cửa sổ 91 ngày. Không thể dựng lại các lượt cũ đã mất. Nhật ký trực tiếp giữ tối đa 2.000 dòng trong trình duyệt và hiển thị 300 dòng cuối khớp bộ lọc.
- Cấu hình Telegram, Discord và ntfy trực tiếp trong phần **Kênh thông báo**. Các mục đã đặt qua biến môi trường sẽ bị khóa trên giao diện.
- Bản sao trong `config/backups` có thể chứa thông tin nhạy cảm, kể cả phiên SQLite. Giữ thư mục này ngoài vùng phục vụ web. Khôi phục từ giao diện tự sao lưu trước rồi chỉ thay voucher, ghi chú và ảnh chụp dữ liệu tài khoản. Xem [hướng dẫn vận hành](admin-operations.md) để phục hồi các phần khác.
- Tùy chọn cài ứng dụng xuất hiện khi trình duyệt hỗ trợ. Bộ nhớ đệm của ứng dụng chỉ lưu tài nguyên tĩnh. Xem dữ liệu và điều khiển phiên yêu cầu kết nối tới Admin.

## Kết nối kênh thông báo

Mở **Cài đặt → Kênh thông báo → Cấu hình**. Tắt chế độ riêng tư để chỉnh sửa. Máy chủ ở chế độ chỉ đọc chỉ cho xem lịch sử gửi.

| Kênh     | Thiết lập                                                                                                                                                                                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Telegram | Tạo bot bằng @BotFather và nhập Bot Token. Gửi /start cho bot, chọn **Tìm Chat ID** rồi kiểm tra ID. Nếu có nhiều cuộc trò chuyện, hãy chọn đúng nơi nhận. Có thể nhập thủ công khi bot đang dùng webhook hoặc chưa nhận được cập nhật. |
| Discord  | Tạo webhook cho kênh văn bản cần nhận tin và dán URL webhook vào biểu mẫu.                                                                                                                                                              |
| ntfy     | Đăng ký cùng một topic trên ntfy.sh hoặc máy chủ HTTPS đã cấu hình. Dùng tên ngẫu nhiên và giữ kín. Nhập token nếu cần. Muốn dùng máy chủ riêng, đặt `CONFIG_NTFY_URL` trên máy chủ rồi khởi động lại Admin.                            |

**Gửi thông báo thử** sẽ liên hệ dịch vụ thật bằng giá trị trên biểu mẫu, kể cả khi chưa bật kênh. Không tự lưu biểu mẫu. Khi dịch vụ chấp nhận, kiểm tra ứng dụng nhận tin, bật kênh, chọn sự kiện rồi nhấn **Lưu kênh** khi Admin đang rảnh. Để trống ô đã cấu hình để giữ nguyên giá trị cũ. Dữ liệu được ghi trong `config.json` ở dạng văn bản và có thể xuất hiện trong các bản sao lưu. Hãy giới hạn quyền truy cập các tệp này. Nếu dùng biến môi trường, khởi động lại máy chủ sau khi thay đổi.

- Tổng điểm được báo khi kết thúc một lượt Rewards do Admin theo dõi, kèm số tài khoản thành công. Khi thiếu dữ liệu, báo cáo ghi rõ chưa xác định số điểm.
- Sau đồng bộ và mỗi giờ khi Admin hoạt động, máy chủ kiểm tra các phiên bị thiếu cookie hoặc có dấu hiệu cần đăng nhập lại trong kết quả đồng bộ, cùng voucher chưa dùng hết hạn trong 7 ngày tới. Danh sách cảnh báo giống nhau đã gửi thành công sẽ không lặp lại trong 24 giờ cho cùng nơi nhận.
- Nhật ký sử dụng bộ lọc `webhookLogFilter` hiện có và có thể chứa email. Chỉ bật cho kênh riêng tư. Kênh cũ chưa chọn sự kiện vẫn dùng cách gửi log trước đây. Các kênh mới mặc định nhận ba loại báo cáo và cảnh báo, chưa bật log.
- Mục **Lịch sử gửi** hiển thị 100 kết quả gần nhất từ tối đa 500 bản ghi trong `config/notification-history.db`. Kết quả thành công cho biết dịch vụ đã chấp nhận yêu cầu. Lịch sử không lưu nội dung tin nhắn hay khóa kết nối.

## Kiểm tra khi phát triển

Mã React và TypeScript nằm trong `dashboard/src`. Chạy `npm run build:ui` để tạo lại `dist/admin` sau khi sửa giao diện. Chạy `npm run check` để dựng toàn bộ dự án, kiểm tra kiểu, test, lint và định dạng. Sau khi cài Chromium bằng `npm run install:browser`, chạy `npm run test:ui`. Các bài kiểm tra tạo máy chủ riêng với dữ liệu mẫu và tiến trình giả.
