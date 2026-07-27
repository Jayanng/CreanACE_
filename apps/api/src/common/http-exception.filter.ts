import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ApiError } from '@cleanace/cleanverse';
import { ZodError } from 'zod';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();

    if (exception instanceof ZodError) {
      return res.status(HttpStatus.BAD_REQUEST).json({
        code: '0001',
        message: 'validation failed',
        data: { issues: exception.issues },
      });
    }

    if (exception instanceof ApiError) {
      return res.status(HttpStatus.OK).json({
        code: exception.code,
        message: exception.message,
        subCode: exception.subCode,
        data: exception.data ?? null,
      });
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      return res.status(status).json(
        typeof body === 'string' ? { code: String(status), message: body } : body,
      );
    }

    const message =
      exception instanceof Error ? exception.message : 'Internal server error';
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: '500',
      message,
      data: null,
    });
  }
}
