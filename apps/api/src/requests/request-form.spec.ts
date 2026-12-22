import { assertFormComplete, cleanFormData } from './request-form';

const schema = [
  { key: 'purpose', label: 'Purpose', type: 'text', required: true },
  { key: 'seats', label: 'Seats', type: 'number', required: false },
  { key: 'needBy', label: 'Needed by', type: 'date', required: false },
  { key: 'size', label: 'Size', type: 'select', options: ['S', 'M'], required: true },
  { key: 'urgentPack', label: 'Express pack', type: 'boolean', required: true },
];

describe('cleanFormData', () => {
  it('keeps only the questions of the type and converts numbers', () => {
    expect(cleanFormData(schema, { purpose: ' Demo ', seats: '3', size: 'M', extra: 'x' }, true)).toEqual({ purpose: 'Demo', seats: 3, size: 'M' });
  });
  it('lets a draft leave required questions empty, but not submit', () => {
    expect(cleanFormData(schema, {}, false)).toEqual({});
    expect(() => cleanFormData(schema, {}, true)).toThrow(/Purpose is required|validation/i);
    expect(() => assertFormComplete(schema, { purpose: 'x' })).toThrow();
    expect(() => assertFormComplete(schema, { purpose: 'x', size: 'S' })).not.toThrow();
  });
  it('rejects wrong types, bad dates and a select value outside the options', () => {
    for (const bad of [{ seats: 'many' }, { needBy: '31/12/2026' }, { needBy: '2026-02-30x' }, { size: 'XL' }, { purpose: 5 }, { urgentPack: 'yes' }]) {
      expect(() => cleanFormData(schema, bad, false)).toThrow();
    }
  });
  it('ignores a schema that is not a list', () => {
    expect(cleanFormData(null, { a: 1 }, true)).toEqual({});
  });
});
