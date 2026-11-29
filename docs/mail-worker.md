# Deploy mail worker riêng trên Railway

API lưu yêu cầu gửi mail vào PostgreSQL. Mail worker dùng cùng database, chuyển các yêu cầu sang BullMQ trên Redis và gửi qua SMTP. Image worker chỉ chứa entry point mail, các module nó import, Prisma Client và dependency runtime từ `deploy/mail-worker`.

1. Tạo service `mail-worker` từ repo `convitkeusao/teamflowx-api`, nhánh `main`, với Root Directory là thư mục gốc của repo.
2. Trong Variables của service worker, đặt `RAILWAY_DOCKERFILE_PATH=Dockerfile.mail-worker`. Giữ Start Command mặc định để Railway dùng lệnh trong Dockerfile. Worker chạy nền và không cần public domain hoặc HTTP healthcheck.
3. Đặt các biến runtime sau trên worker.

| Biến | Giá trị |
| --- | --- |
| `REDIS_URL` | `${{Redis.REDIS_URL}}` khi service Redis tên `Redis` và nằm cùng environment. |
| `DATABASE_URL_POOLED` hoặc `DATABASE_URL` | Cùng PostgreSQL với API. |
| `TOTP_ENCRYPTION_KEY` | Cùng giá trị với API để giải mã OTP và dữ liệu email đang chờ. |
| `BREVO_API_KEY`, `MAIL_SENDER` | Gửi qua Brevo HTTPS trên Railway Trial hoặc Hobby. Dùng API key và địa chỉ gửi đã xác minh trong Brevo. |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS` | Cấu hình SMTP khi không đặt `BREVO_API_KEY`. SMTP trên Railway cần Pro trở lên. |
| `MAIL_FROM_NAME` | Tên người gửi, mặc định là `Teamflow`. |
| `MAIL_QUEUE_PREFIX` | Nếu worker cũ có cấu hình riêng, dùng cùng giá trị. Mặc định là `teamflowx`. |

Deploy worker và kiểm tra log khởi động. Sau đó đổi Start Command của API thành `npm start` và deploy lại API nếu trước đó dùng `npm run start:all`. Thử đăng nhập bằng OTP và kiểm tra email cùng log của service worker. PostgreSQL giữ lại các yêu cầu đang chờ trong lúc chuyển đổi.

Để build image khi có Docker, chạy `docker build -f Dockerfile.mail-worker -t teamflowx-mail-worker .` từ root. Khi nâng phiên bản dependency worker ở package backend, cập nhật manifest và lockfile trong `deploy/mail-worker` rồi tạo lại image.
