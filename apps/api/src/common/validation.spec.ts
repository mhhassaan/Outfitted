import { flattenValidationErrors } from './validation';

describe('flattenValidationErrors', () => {
  it('reports one message per field when several rules give the same text', () => {
    const out = flattenValidationErrors([{ property: 'comment', constraints: { isString: 'a reason is required', maxLength: 'a reason is required' } }]);
    expect(out).toEqual([{ field: 'comment', message: 'a reason is required' }]);
  });
});
