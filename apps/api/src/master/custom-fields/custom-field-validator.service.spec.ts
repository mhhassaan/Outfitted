import { CustomFieldValidatorService } from './custom-field-validator.service';

const check = CustomFieldValidatorService.checkValue;

describe('CustomFieldValidatorService.checkValue (FR-CFG-008)', () => {
  it('validates text, numbers, dates, booleans and dropdowns', () => {
    expect(check({ type: 'TEXT', options: null }, '  hi ', false)).toEqual({ value: 'hi' });
    expect(check({ type: 'TEXT', options: null }, 5, false)).toHaveProperty('error');
    expect(check({ type: 'NUMBER', options: null }, 16, false)).toEqual({ value: 16 });
    expect(check({ type: 'NUMBER', options: null }, '16', false)).toHaveProperty('error');
    expect(check({ type: 'NUMBER', options: null }, '16.5', true)).toEqual({ value: 16.5 });
    expect(check({ type: 'DATE', options: null }, '2026-02-30', false)).toHaveProperty('error');
    expect(check({ type: 'DATE', options: null }, '2026-02-28', false)).toEqual({ value: '2026-02-28' });
    expect(check({ type: 'BOOLEAN', options: null }, true, false)).toEqual({ value: true });
    expect(check({ type: 'BOOLEAN', options: null }, 'yes', false)).toHaveProperty('error');
    expect(check({ type: 'BOOLEAN', options: null }, 'yes', true)).toEqual({ value: true });
    expect(check({ type: 'DROPDOWN', options: ['A', 'B'] }, 'B', false)).toEqual({ value: 'B' });
    expect(check({ type: 'DROPDOWN', options: ['A', 'B'] }, 'C', false)).toHaveProperty('error');
  });

  it('refuses text over 500 characters', () => {
    expect(check({ type: 'TEXT', options: null }, 'x'.repeat(501), false)).toHaveProperty('error');
  });
});
