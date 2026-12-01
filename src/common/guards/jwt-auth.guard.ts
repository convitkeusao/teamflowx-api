import { Injectable, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Public } from '../../modules/auth/decorators/public.decorator.js';
import { measurePerformance } from '../http/request-performance.js';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    if (context.getType() !== 'http') {
      return true;
    }

    if (this.reflector.get(Public, context.getHandler())) {
      return true;
    }

    return measurePerformance('auth', () => super.canActivate(context) as Promise<boolean>);
  }
}
