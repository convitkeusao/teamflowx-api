# Mail worker

API ghi OTP và yêu cầu gửi email vào PostgreSQL. [Repo teamflowx-mail-worker](https://github.com/convitkeusao/teamflowx-mail-worker) xử lý các yêu cầu qua Redis và gửi bằng Mailjet.

Trên Railway, chạy API bằng `npm start`. Với service mail worker, chọn repo riêng và dùng Dockerfile ở root. Nếu dùng lại service cũ, xóa biến `RAILWAY_DOCKERFILE_PATH` đang trỏ tới `Dockerfile.mail-worker`. Giữ cùng PostgreSQL, Redis, `MAIL_QUEUE_PREFIX` và `TOTP_ENCRYPTION_KEY` khi chuyển để worker xử lý yêu cầu đang chờ.

Backend tiếp tục quản lý migration cho các bảng worker sử dụng. Xem README của repo worker để cấu hình Mailjet và kiểm tra gửi OTP sau khi deploy.
