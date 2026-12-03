# Kiểm thử API và thời gian phản hồi

## Kết quả ngày 01/12/2026

Backend khởi động từ entry point NestJS của dự án. Bộ kiểm thử gửi 285 request HTTP, đối chiếu dữ liệu trả về và ghi nhận ít nhất một phản hồi thành công cho **106/106 cặp phương thức và đường dẫn** đã đăng ký, tính cả hai nhóm `/projects` và `/groups`. Cả 100 bài test có sẵn cũng đạt.

Các luồng đã chạy gồm đăng nhập OTP, OAuth, MFA, phiên đăng nhập, xóa tài khoản, tạo dự án, mời thành viên, chuyển quyền và gán tag. Trên bảng Kanban, bộ test tạo và di chuyển task, tải ảnh bìa JPEG lên rồi đọc lại, sửa nhãn, bình luận và checklist, kiểm tra lịch sử, lưu trữ, khôi phục và xóa. Một client WebSocket tham gia bảng, nhận đúng task vừa tạo qua HTTP rồi rời bảng.

Một khác biệt trong dữ liệu trả về xuất hiện ở cả hai đường dẫn dự án. Khi tạo và liệt kê dự án đã liên kết GitHub, API trả `githubRepositoryName`. Phản hồi đọc chi tiết và cập nhật dự án thiếu trường này. Driver `pg` cũng phát cảnh báo tương thích về các truy vấn chồng nhau trên cùng một kết nối trong lúc kiểm thử Kanban.

## Thời gian trên Railway

Máy đo gọi trực tiếp host Railway trong cấu hình frontend. Mười cặp GET được gửi xen kẽ, tuần tự và dùng lại kết nối HTTPS. Cả 20 phản hồi đều trả HTTP 200 và `{"status":"ok"}`. Cột backend lấy từ `handler` trong header `Server-Timing`. HTTP được đo tới khi nhận đủ nội dung.

| Endpoint | HTTP lần đầu | Backend lần đầu | HTTP trung vị 9 lần sau | Backend trung vị 9 lần sau |
| --- | ---: | ---: | ---: | ---: |
| `GET /health/live` | 966 ms | 5,0 ms | 228 ms | 0,2 ms |
| `GET /health/ready` | 1.415 ms | 1.207,4 ms | 402 ms | 176,3 ms |

`/health/live` trả một đối tượng tĩnh. `/health/ready` chạy thêm đúng một câu `SELECT 1` qua Prisma. Đường từ máy đo tới Railway đã mất khoảng 228 ms ở request tĩnh. Bên trong backend, một lượt đi qua driver, kết nối và database tăng thời gian xử lý khoảng 176 ms ở trung vị. Mẫu đầu của `/health/ready` mất hơn một giây trong backend. Các số đo này chưa tách được thời gian chờ kết nối, đường truyền tới database và thời gian xử lý phía dịch vụ PostgreSQL.

## Số lượt gọi SQL của API nghiệp vụ

Trên database tạm, bộ đo bật `PERFORMANCE_SAMPLE_RATE=1` và ghép từng request với trace của backend bằng `X-Request-Id`. Mỗi trường hợp chạy một lần làm nóng và mười lần đo tuần tự. Bảng có một cột và mười task giao cho người đang đăng nhập trước khi đo đọc.

| API | Số lượt gọi SQL trung vị qua Prisma |
| --- | ---: |
| `GET /users/me` | 4 |
| `GET /boards/:boardId/tasks` | 14 |
| `GET /tasks/:taskId` | 11 |
| `POST /boards/:boardId/tasks` | 13 |

Số lượt gọi bao gồm kiểm tra phiên và quyền truy cập. Khi tạo task, backend còn lấy vị trí, ghi task và ghi lịch sử trong transaction. Các bước phụ thuộc dữ liệu từ lần gọi trước phải chờ database nhiều lần trong cùng một request. Thời gian thực tế của các route có đăng nhập trên Railway cần trace của chính request đó. Bộ đếm trên chạy ở môi trường kiểm thử.

## Chạy lại

Chạy tại thư mục gốc của repo backend với phiên bản Node phù hợp trong `package.json`. Trên checkout mới, cài dependency bằng `npm ci`.

```sh
npm run test:api
```

Lệnh tự sinh Prisma Client, biên dịch TypeScript, khởi động backend và PGlite trên cổng loopback tạm. Nó tạo các bảng xác thực mà lịch sử migration hiện tại giả định đã tồn tại, sau đó chạy 39 migration của dự án. OTP và lời mời được đọc từ dữ liệu thư của môi trường thử. Google và GitHub dùng phản hồi mô phỏng ở phía nhà cung cấp. Database trong bộ nhớ được giải phóng khi kết thúc. Lệnh trả mã lỗi nếu một assertion thất bại hoặc có route chưa được gọi thành công.

Để đo lại hai endpoint công khai trên bản triển khai, chạy lệnh sau.

```sh
npm run test:api:timing -- https://teamflowx-api-production.up.railway.app
```

Lệnh này gửi mười cặp GET đọc trạng thái và in riêng lần đầu cùng trung vị chín lần tiếp theo. Có thể thay URL bằng địa chỉ backend local hoặc URL proxy có tiền tố `/api`.
