import { Public } from './modules/auth/decorators/public.decorator.js';
import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppService } from './app.service.js';
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}
  @Public()
  @Get()
  getHello(@Req() request: Request, @Res({ passthrough: true }) response: Response): string {
    response.vary('Accept');
    if (request.accepts(['text/plain', 'text/html']) === 'text/html') {
      response.type('html');
      return this.appService.getWelcomePage();
    }
    response.type('text');
    return this.appService.getHello();
  }
}
