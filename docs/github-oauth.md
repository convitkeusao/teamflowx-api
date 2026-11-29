# Đăng nhập bằng GitHub OAuth App

1. Mở **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Dùng URL frontend cho **Homepage URL**. Ví dụ local là `http://localhost:5173`.
3. Dùng URL callback của backend cho **Authorization callback URL**. Ví dụ local là `http://localhost:3000/auth/oauth/github/callback`.
4. Tạo client secret và thêm cấu hình dưới đây vào `.env` của backend.

```dotenv
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GITHUB_REDIRECT_URI=http://localhost:3000/auth/oauth/github/callback
```

Điền client ID và secret của OAuth App, khởi động lại backend và bắt đầu thử đăng nhập từ nút GitHub trên frontend.

Với production, tạo một OAuth App riêng và đặt callback thành URL HTTPS của backend kèm đường dẫn `/auth/oauth/github/callback`. Đặt ba biến tương ứng trên service API trước khi deploy. Giữ `FRONTEND_URL` trỏ tới frontend để API chuyển trình duyệt về đúng trang sau khi đăng nhập.

Các biến `PROJECT_GITHUB_APP_*` thuộc luồng kết nối repository của dự án. Giữ chúng nếu sử dụng tích hợp đó.
