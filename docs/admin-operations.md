# Vận hành Admin sau khi nâng cấp

## Khởi động trên máy cá nhân

1. Đợi lượt chạy và đồng bộ kết thúc rồi đóng máy chủ cũ. Máy chủ cũ không tự nạp lớp bảo vệ mới khi trình duyệt tải lại giao diện.
2. Với bản cài mới, chạy `npm ci`, `npm run install:browser`, `npm run build`. Tạo `.env` từ `env.example` nếu chưa có. Chạy `npm run setup:config` để thêm cấu hình mặc định còn thiếu. Giữ nguyên các tệp hiện có khi nâng cấp.
3. Khi đã có bản build và dữ liệu cũ, chạy `npm run backup` trong lúc không có tác vụ ghi. Nếu kho đã hỏng, sao chép riêng cả tệp lỗi và tệp .bak trước khi phục hồi.
4. Chọn một lệnh trong bảng. Mở [Admin](http://127.0.0.1:3020) rồi nhập `ADMIN_TOKEN`. Nếu biến này chưa đặt, lần khởi động cục bộ đầu tiên tạo mã trong `config/admin-token`. Đây là mã riêng của Admin, không dùng mật khẩu Microsoft. Không gửi mã qua chat, tham số URL hoặc ảnh chụp.
5. Kiểm tra tài khoản, thời điểm đồng bộ và số lượng voucher. Khởi động mặc định không tự liên hệ Microsoft. Không cần chạy tác vụ thật để kiểm tra giao diện.

| Lệnh                            | Phạm vi                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm run admin`                 | Admin cổng 3020 và bộ điều khiển nội bộ.                                                                                      |
| `npm run admin:api`             | Admin 3020 và Control API 3010 trong cùng tiến trình. Dùng lệnh này để hai cổng có cùng trạng thái, lịch sử và luồng sự kiện. |
| `npm run api`                   | Chỉ Control API, trừ khi đặt `ADMIN_ENABLED=true`. Cấu hình `API_TOKEN` riêng theo [Control API](control-api.md).             |
| `bash scripts/nix/run.sh admin` | Khởi động Admin qua Nix. Dùng đối số `admin:api` cho hai cổng. Launcher cài lại thư viện và build trước khi chạy.             |

Không khởi động hai dịch vụ độc lập nếu cần theo dõi cùng một lượt. Khóa SQLite trong thư mục config ngăn hai bộ chạy mới ghi đồng thời, không đồng bộ bộ nhớ của các máy chủ khác nhau. Để chia sẻ khóa phải dùng chung thư mục dữ liệu trên hệ thống tệp hỗ trợ khóa SQLite. Không xóa tệp khóa khi dịch vụ đang chạy.

## Truy cập và dữ liệu

- Phiên đăng nhập Admin có thời hạn 8 giờ và mất hiệu lực khi máy chủ khởi động lại. Đăng xuất đóng luồng SSE của phiên. Dùng `ADMIN_READ_ONLY=true` để chặn sửa, xóa, đồng bộ, điều khiển tiến trình và mở mã trong Admin. Biến này không thay đổi quyền Control API độc lập.
- Giữ mặc định `127.0.0.1`. Khi đổi sang địa chỉ ngoài loopback cần cả `ADMIN_TOKEN` và `ADMIN_ORIGIN`. Với reverse proxy, chuyển nguyên Host, dùng HTTPS và tắt bộ đệm SSE. Không công khai cổng Admin trực tiếp. Khởi động lại khi đổi biến môi trường hoặc danh sách tài khoản.
- Đặt `ADMIN_SYNC_ON_START=true` nếu muốn đồng bộ ngay khi mở máy chủ có quyền ghi. Giao diện phân biệt lần thử và lần thành công gần nhất. Việc đã lưu cookie chưa xác nhận phiên còn hiệu lực. Phần trăm tiến độ dùng số tài khoản thành công trên tổng số, không dự đoán thời gian còn lại.
- Danh sách và JSON xuất từ Admin không có mã quà, PIN hay liên kết đổi quà. Dùng nút **Mở mã** để xem trong hộp thoại. Mã tự ẩn sau 60 giây hoặc khi ẩn tab. Thao tác sao chép vẫn lưu mã vào clipboard của hệ điều hành.
- Tích hợp HTTP dùng `Authorization: Bearer <ADMIN_TOKEN>`. Trình duyệt dùng `POST /api/login` với JSON có trường `token` và cookie HttpOnly. `POST /api/vouchers/{id}/reveal` nhận thân JSON rỗng. PATCH chỉ nhận `status` và `notes`. PATCH và DELETE gửi `If-Match` bằng giá trị `revision` dạng số thập phân. Nếu gặp 409, tải lại và so sánh trước khi sửa tiếp. Mã 428 báo thiếu phiên bản.
- Admin mặc định giữ tối đa 2.000 dòng log trong bộ nhớ và 20 lượt trong lịch sử. Bản chạy kết hợp theo cấu hình API. Log đã chuyển ra hệ thống ngoài tuân theo thời hạn lưu riêng của từng dịch vụ.

## Docker

Đặt `ADMIN_TOKEN` riêng trong .env. Chạy `docker compose -f compose.yaml -f compose.admin.yaml config --quiet` trước, sau đó dùng `docker compose -f compose.yaml -f compose.admin.yaml up -d --build`. Cấu hình bổ sung dùng cùng dịch vụ và volume với bản gốc. Dừng dịch vụ cũ và sao lưu trước khi chuyển. Cấu hình này chỉ chạy Admin, không chạy cron hoặc tác vụ lúc khởi động, chỉ mở cổng máy chủ cục bộ 3020 và mặc định chỉ đọc. Múi giờ mặc định là Asia/Ho_Chi_Minh. Cấu hình Compose gốc vẫn có lịch riêng và chạy ngay khi khởi động.

## Sao lưu và quay lui

- `npm run backup` tạo thư mục có ngày giờ trong `config/backups/`. Chỉ dùng bản có dấu `COMPLETE`. Công cụ xác minh JSON và dùng SQLite backup cùng quick_check cho cơ sở dữ liệu phiên đang tồn tại. Tệp sao lưu chứa thông tin đăng nhập phiên và mã quà ở dạng có thể đọc. Giới hạn quyền truy cập, lưu bản sao ngoài máy trong nơi được bảo vệ. Quản lý riêng .env và mã Admin. Không đưa thư mục config, sessions hoặc bản sao lên Git.
- Trước mỗi lần ghi kho hợp lệ, máy chủ giữ bản liền trước tại `config/admin-store.json.bak`. Nếu đọc lỗi, máy chủ dừng ghi. Khi cần phục hồi, dừng toàn bộ tác vụ, sao chép hiện trạng sang thư mục khác rồi đối chiếu số lượng, ID đơn và trạng thái mới phát sinh. Chỉ thay tệp cần phục hồi bằng bản đã kiểm tra. Giữ nguyên dữ liệu mới hơn chưa đối chiếu.
- Khi phục hồi SQLite, di chuyển cả tệp cũ và các tệp -wal, -shm liên quan sang thư mục cách ly sau khi dừng dịch vụ. Đặt bản SQLite độc lập đã xác minh vào đường dẫn phiên. Không ghép tệp WAL cũ với bản phục hồi.
- Khi quay lui mã nguồn, dùng bản mã và lockfile tương thích với dữ liệu đã chọn, cài lại và build. Các phiên bản cũ có thể thiếu bảo vệ đăng nhập và làm mất trường voucher khi sửa trạng thái. Giữ máy chủ cũ ngoại tuyến nếu phải đối chiếu dữ liệu.

## Kiểm tra ngoại tuyến

Chạy `npm run check` để build, kiểm tra kiểu, chạy test, ESLint và Prettier. Sau khi cài Chromium, chạy `npm run test:ui`. Các bài kiểm tra chạy máy chủ riêng với tài khoản giả, thư mục riêng và tiến trình mẫu. Không dùng thông tin đăng nhập cá nhân. CI khai báo Windows và Linux, Node.js 24 và 26. Kết quả cục bộ không thay thế kết quả CI trên những môi trường khác.
