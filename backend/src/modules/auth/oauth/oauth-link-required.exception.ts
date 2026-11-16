import { ForbiddenException } from '@nestjs/common';

export class OAuthLinkRequiredException extends ForbiddenException {
  constructor() {
    super('Hãy đăng nhập TeamflowX trước rồi liên kết tài khoản OAuth.');
  }
}
