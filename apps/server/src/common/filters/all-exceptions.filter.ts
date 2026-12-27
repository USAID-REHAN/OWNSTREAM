import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { isUnusableValue } from '../db-errors';

export interface ErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
}

/** Gives every error the same shape and never leaks internal details. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const body = this.toBody(exception);
    if (host.getType() !== 'http') {
      // Realtime handlers answer through acknowledgements and never throw on purpose,
      // so anything that reaches here is unexpected: log it, never echo details to the socket.
      this.logger.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
      return;
    }
    const response = host.switchToHttp().getResponse<Response>();
    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
    }
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ErrorBody {
    if (!(exception instanceof HttpException)) {
      // Errors of the web framework itself, such as a body that is too large. "expose" marks a text meant for the client.
      const { status, expose, message } = (exception ?? {}) as { status?: number; expose?: boolean; message?: string };
      if (expose && status && status >= 400 && status < 500) {
        return { statusCode: status, message: message ?? 'Bad request', error: STATUS_CODES[status] ?? 'Error' };
      }
      if (isUnusableValue(exception)) {
        // Logged, because it can also be a mistake of the server.
        this.logger.warn(`The database refused a value: ${message}`);
        return { statusCode: HttpStatus.BAD_REQUEST, message: 'A value is missing, too large or has characters that cannot be saved', error: 'Bad Request' };
      }
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
        error: STATUS_CODES[HttpStatus.INTERNAL_SERVER_ERROR] ?? 'Error',
      };
    }
    const statusCode = exception.getStatus();
    const res = exception.getResponse();
    const fallbackError = STATUS_CODES[statusCode] ?? 'Error';
    if (typeof res === 'string') {
      return { statusCode, message: res, error: fallbackError };
    }
    const { message, error } = res as { message?: string | string[]; error?: string };
    return { statusCode, message: message ?? exception.message, error: error ?? fallbackError };
  }
}
