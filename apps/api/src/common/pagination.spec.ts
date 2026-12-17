import { parseFilters, parsePagination, parseSort, toPage } from './pagination';

describe('pagination helpers', () => {
  it('defaults to page 1, size 25', () => {
    expect(parsePagination({})).toEqual({ page: 1, pageSize: 25, skip: 0, take: 25 });
  });
  it('computes skip and accepts strings', () => {
    expect(parsePagination({ page: '3', pageSize: '10' })).toMatchObject({ skip: 20, take: 10 });
  });
  it.each([[{ pageSize: 101 }], [{ pageSize: 0 }], [{ page: 0 }], [{ page: 'x' }], [{ pageSize: 1.5 }]])('rejects %j with INVALID_FILTER', (q) => {
    expect(() => parsePagination(q)).toThrow(expect.objectContaining({ code: 'INVALID_FILTER' }));
  });
  it('shapes the page response', () => {
    expect(toPage(['a'], 31, { page: 2, pageSize: 25 })).toEqual({ items: ['a'], total: 31, page: 2, pageSize: 25 });
  });
  it('sort: whitelist, direction, fallback', () => {
    expect(parseSort('name:desc,id', ['name', 'id'], [])).toEqual([
      { field: 'name', direction: 'desc' },
      { field: 'id', direction: 'asc' },
    ]);
    expect(parseSort(undefined, ['name'], [{ field: 'name', direction: 'asc' }])).toHaveLength(1);
    expect(() => parseSort('secret:asc', ['name'], [])).toThrow(expect.objectContaining({ code: 'INVALID_FILTER' }));
    expect(() => parseSort('name:up', ['name'], [])).toThrow(expect.objectContaining({ code: 'INVALID_FILTER' }));
  });
  it('filters: nested, flat and comma separated; unknown filters are 400', () => {
    expect(parseFilters({ filter: { status: 'A,B', q: ['x', 'y'] } }, ['status', 'q'])).toEqual({ status: ['A', 'B'], q: ['x', 'y'] });
    expect(parseFilters({ 'filter[status]': 'A' }, ['status'])).toEqual({ status: ['A'] });
    expect(() => parseFilters({ filter: { nope: '1' } }, ['status'])).toThrow(expect.objectContaining({ code: 'INVALID_FILTER' }));
  });
});
