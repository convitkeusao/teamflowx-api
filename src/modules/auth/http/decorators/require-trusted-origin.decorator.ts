import { applyDecorators, UseGuards } from '@nestjs/common';
import {
  TrustedOriginGuard,
  TrustedOriginMode,
} from '../guards/trusted-origin.guard.js';

export function RequireTrustedOrigin(mode: 'always' | 'cookie' = 'always') {
  return applyDecorators(
    TrustedOriginMode(mode),
    UseGuards(TrustedOriginGuard),
  );
}
