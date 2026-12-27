import { ArgumentsHost, BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function hostWith(response: { status: jest.Mock; json: jest.Mock }): ArgumentsHost {
  return { getType: () => 'http', switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost;
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  let response: { status: jest.Mock; json: jest.Mock };

  beforeEach(() => {
    response = { status: jest.fn(), json: jest.fn() };
    response.status.mockReturnValue(response);
  });

  it('keeps the message of an HTTP error', () => {
    filter.catch(new NotFoundException('Profile not found'), hostWith(response));

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ statusCode: 404, message: 'Profile not found', error: 'Not Found' });
  });

  it('passes validation messages through', () => {
    filter.catch(new BadRequestException(['displayName must be a string']), hostWith(response));

    expect(response.json).toHaveBeenCalledWith({
      statusCode: 400,
      message: ['displayName must be a string'],
      error: 'Bad Request',
    });
  });

  it('hides the details of unexpected errors', () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    filter.catch(new Error('connection string with password'), hostWith(response));

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
      error: 'Internal Server Error',
    });
  });

  it('answers a request that the web framework cannot read with its own 4xx', () => {
    const tooLarge = Object.assign(new Error('request entity too large'), { status: 413, expose: true });
    filter.catch(tooLarge, hostWith(response));

    expect(response.status).toHaveBeenCalledWith(413);
    expect(response.json).toHaveBeenCalledWith({ statusCode: 413, message: 'request entity too large', error: 'Payload Too Large' });
  });

  it('answers 400 to a value the database cannot save, without its message', () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const refused = Object.assign(new Error('null value in column "title" of relation "games"'), { driverError: { code: '23502' } });
    filter.catch(refused, hostWith(response));

    expect(response.status).toHaveBeenCalledWith(400);
    expect(JSON.stringify(response.json.mock.calls)).not.toContain('relation');
  });
});
