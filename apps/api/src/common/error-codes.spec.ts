import { AllExceptionsFilter } from './http-exception.filter';

describe('oversize bodies', () => {
  const render = (e: unknown) => (new AllExceptionsFilter({} as never, {} as never, {} as never) as unknown as { render(e: unknown): { error: { code: string } } }).render(e).error.code;

  it('an oversize JSON body is PAYLOAD_TOO_LARGE, a multer style 413 stays FILE_TOO_LARGE', () => {
    expect(render({ status: 413, expose: true, type: 'entity.too.large', message: 'request entity too large' })).toBe('PAYLOAD_TOO_LARGE');
    expect(render({ status: 413, expose: true, message: 'File too large' })).toBe('FILE_TOO_LARGE');
  });
});
