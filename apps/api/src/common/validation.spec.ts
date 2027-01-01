import { ApproveBody, RejectBody } from '../approvals/approvals.dto';
import { ExtendBody } from '../loans/loans.dto';
import { plainServiceMessage } from './plain-message';
import { createValidationPipe, flattenValidationErrors } from './validation';

describe('flattenValidationErrors', () => {
  it('reports one message per field when several rules give the same text', () => {
    const out = flattenValidationErrors([{ property: 'comment', constraints: { isString: 'a reason is required', maxLength: 'a reason is required' } }]);
    expect(out).toEqual([{ field: 'comment', message: 'a reason is required' }]);
  });
});

describe('plain messages', () => {
  const run = async (cls: new () => object, body: object) => {
    const pipe = createValidationPipe();
    try {
      await pipe.transform(body, { type: 'body', metatype: cls });
      return [];
    } catch (e) {
      return ((e as { getResponse(): { details: { fields: { field: string; message: string }[] } } }).getResponse().details.fields ?? []).map((f) => f.message);
    }
  };

  it('asks for a reason in plain words when a reject has no comment', async () => {
    expect(await run(RejectBody, {})).toEqual(['A reason is required']);
    expect(await run(RejectBody, { comment: 'x'.repeat(1001) })).toEqual(['A reason must be 1,000 characters or less']);
  });

  it('asks for a reason when a loan extension has none', async () => {
    expect(await run(ExtendBody, {})).toEqual(['A reason is required']);
    expect(await run(ExtendBody, { reason: 'short' })).toEqual(['A reason must be 10 to 500 characters']);
  });

  it('rewrites the default class-validator texts', async () => {
    expect(await run(ApproveBody, { comment: 5 })).toContain('Comment must be text');
    expect(await run(ApproveBody, { extra: 1 })).toEqual(['Extra is not allowed']);
  });

  it('adds the field name to a fragment and starts with a capital letter', () => {
    expect(plainServiceMessage('lines[0].assetId', 'must be a UUID')).toBe('Asset must be a UUID');
    expect(plainServiceMessage('reason', 'unknown user')).toBe('Unknown user');
  });
});
