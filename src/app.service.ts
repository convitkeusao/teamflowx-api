import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolveFrontendUrl } from './config/frontend-url.js';

@Injectable()
export class AppService {
  constructor(private readonly config: ConfigService) {}

  getHello(): string {
    return 'Welcome to Teamflow X!';
  }

  getWelcomePage(): string {
    const url = URL.parse(resolveFrontendUrl(this.config));
    const frontendLink = url && ['https:', 'http:'].includes(url.protocol)
      ? `<a class="primary" href="${url.origin.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">Mở TeamflowX</a>`
      : '';

    return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TeamflowX API</title>
  <style>
    :root { font: 100%/1.55 system-ui, sans-serif; color: #1f2328; background: #f6f8fa; }
    * { box-sizing: border-box; }
    body { min-height: 100vh; min-height: 100svh; margin: 0; display: grid; place-items: center; padding: clamp(1rem, 5vw, 3rem); }
    main { width: min(100%, 42rem); padding: clamp(1.5rem, 7vw, 4rem); border: 1px solid #d1d9e0; border-top: 0; background: #fff; position: relative; }
    main::before { content: ""; position: absolute; inset: 0 0 auto; height: 5px; background: linear-gradient(90deg, #0969da 0 33%, #1a7f37 33% 52%, #8250df 52% 76%, #0969da 76%); }
    h1 { margin: 0; font-size: clamp(2rem, 7vw, 4rem); line-height: 1.12; letter-spacing: -.05em; }
    h1 span { color: #0550ae; }
    p { margin: 1rem 0 1.75rem; color: #59636e; }
    nav { display: flex; flex-wrap: wrap; gap: .75rem; }
    a { display: inline-flex; min-height: 2.75rem; align-items: center; padding: .5rem 1rem; border: 1px solid #d1d9e0; color: #1f2328; font-weight: 600; text-decoration: none; }
    a:hover { background: #f6f8fa; }
    a.primary { border-color: #0969da; color: #fff; background: #0969da; }
    a.primary:hover { background: #0550ae; }
    a:focus-visible { outline: 2px solid #0969da; outline-offset: 3px; }
  </style>
</head>
<body>
  <main>
    <h1>TeamflowX <span>API</span></h1>
    <p>Dịch vụ hỗ trợ đăng nhập, quản lý dự án và theo dõi công việc trên TeamflowX.</p>
    <nav aria-label="Liên kết dịch vụ">
      ${frontendLink}
      <a href="/health/ready">Kiểm tra kết nối</a>
    </nav>
  </main>
</body>
</html>`;
  }
}
