# TeamflowX Backend

API NestJS dùng PostgreSQL và Prisma. Chạy các lệnh dưới đây ở thư mục gốc của repo API (`backend` trong workspace chung).

## 1. Cài đặt và cấu hình

Dùng Node.js 24.15 trở lên trong nhánh 24 cùng npm. Chuẩn bị một database PostgreSQL cho môi trường phát triển. Tài khoản chạy migration cần quyền tạo bảng và bật extension `pg_trgm`. Ví dụ, nếu đã cài công cụ dòng lệnh PostgreSQL và có tài khoản `postgres`, tạo database bằng `createdb -h localhost -U postgres teamflowx`.

```sh
npm ci
```

Tạo file `.env` trong thư mục backend với các giá trị dưới đây. Thay `MAT_KHAU_POSTGRES` bằng mật khẩu PostgreSQL của bạn.

```dotenv
NODE_ENV=development
DATABASE_URL=postgresql://postgres:MAT_KHAU_POSTGRES@localhost:5432/teamflowx
PORT=3000
FRONTEND_URL=http://localhost:5173
API_BASE_URL=http://localhost:3000
```

Xóa dòng `DATABASE_URL_POOLED=` nếu chỉ dùng kết nối trực tiếp. Nếu điền URL qua pool, hãy trỏ cả hai URL đến cùng một database. Prisma CLI dùng `DATABASE_URL` và API ưu tiên `DATABASE_URL_POOLED` khi biến này có mặt.

Chạy lệnh sau ba lần để tạo giá trị riêng cho `JWT_ACCESS_SECRET`, `JWT_MFA_SECRET` và `OTP_PEPPER`.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Tạo giá trị `TOTP_ENCRYPTION_KEY` bằng lệnh sau rồi điền cả bốn giá trị vào `.env`. Mail worker cần dùng cùng `TOTP_ENCRYPTION_KEY` với backend.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Để dùng đăng nhập Google, đặt `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` và `GOOGLE_REDIRECT_URI=http://localhost:3000/auth/oauth/google/callback`. Với GitHub, đặt `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` và `GITHUB_REDIRECT_URI=http://localhost:3000/auth/oauth/github/callback`. Dùng đúng địa chỉ callback khi cấu hình ứng dụng trên Google hoặc GitHub.

## 2. Khởi tạo database

Chỉ chạy hai lệnh sau một lần trên **database local mới, trống**. Các migration hiện tại cần các bảng xác thực có sẵn. Lệnh đầu tạo các bảng đó từ [SQL khởi tạo](prisma/auth-baseline.sql). Lệnh thứ hai khởi tạo lịch sử Prisma bằng cách đánh dấu migration đầu tiên, vốn chỉ chạy `SELECT 1`, là đã áp dụng.

```sh
npx prisma db execute --config prisma7.config.ts --file prisma/auth-baseline.sql
npx prisma migrate resolve --config prisma7.config.ts --applied 20261119153500_add_email_delivery_queue
```

Chạy hai lệnh sau để áp dụng migration còn thiếu và sinh Prisma Client. Nếu đã có database TeamflowX cùng lịch sử migration, bắt đầu từ đây.

```sh
npx prisma migrate deploy --config prisma7.config.ts
npm run generate
```

## 3. Chạy API

```sh
npm run start:dev
```

Mở `http://localhost:3000/health/ready`. API trả về `{"status":"ok"}` khi truy vấn thử PostgreSQL thành công. Sau đó mở terminal khác để [chạy frontend](https://github.com/convitkeusao/teamflowx#chạy-frontend-local). Nếu cần thử đăng nhập qua email, [chạy thêm mail worker](https://github.com/convitkeusao/teamflowx-mail-worker#chạy-mail-worker-local) để lấy OTP.

Để build và chạy bản đã biên dịch, dừng tiến trình phát triển rồi chạy các lệnh sau.

```sh
npm run build
npm start
```

## 4. Cấu trúc mã nguồn và xử lý lỗi

```text
src/
├── common/
│   └── http/
│       ├── errors/http-exception.filter.ts
│       ├── http-api.module.ts
│       ├── pagination.ts
│       └── upstream-json.ts
├── modules/
│   ├── activity/
│   ├── auth/
│   ├── boards/
│   ├── columns/
│   ├── health/
│   ├── labels/
│   ├── projects/
│   ├── realtime/
│   ├── tasks/
│   │   ├── checklists/
│   │   ├── comments/
│   │   ├── dashboard/
│   │   ├── dto/
│   │   ├── board-tasks.controller.ts
│   │   ├── tasks.controller.ts
│   │   ├── tasks.module.ts
│   │   └── tasks.service.ts
│   └── users/
└── prisma/
    ├── prisma-error.ts
    └── prisma.service.ts
```

- HTTP dùng exception của NestJS ngay tại nơi phát hiện lỗi. `ValidationPipe` kiểm tra DTO, còn `HttpExceptionFilter` nhận exception và trả `statusCode`, `error`, `message`, cùng `code` hoặc `details` khi có. Lỗi ngoài dự kiến được ghi log ở server và trả thông báo 500 chung.
- Lỗi Prisma đã biết được kiểm tra theo mã và ánh xạ sang exception phù hợp với từng thao tác. Ví dụ, cập nhật board đã bị xóa trả `NotFoundException`, còn tạo nhãn trùng trả `ConflictException`.
- Gateway ném `WsException`. Filter trả `{ success: false, message }` qua acknowledgement khi client gửi callback, hoặc phát sự kiện `exception`.
- `PaginatedResponse<T>` giữ kiểu của từng phần tử trong danh sách. `readUpstreamJson<T>` suy ra kiểu từ hàm kiểm tra payload và ném `BadGatewayException` nếu dịch vụ bên ngoài gửi dữ liệu sai cấu trúc.
