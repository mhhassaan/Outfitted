import { locationTypeProblem } from './locations.service';

describe('location type rules (BR-147)', () => {
  it('lets a type sit only below a higher level', () => {
    expect(locationTypeProblem('SITE', null)).toBeNull();
    expect(locationTypeProblem('SITE', 'SITE')).not.toBeNull();
    expect(locationTypeProblem('BUILDING', null)).not.toBeNull();
    expect(locationTypeProblem('FLOOR', 'BUILDING')).toBeNull();
    expect(locationTypeProblem('ROOM', 'FLOOR')).toBeNull();
    expect(locationTypeProblem('AREA', 'ROOM')).toBeNull();
    expect(locationTypeProblem('DESK', 'ROOM')).toBeNull();
    expect(locationTypeProblem('ROOM', 'DESK')).not.toBeNull();
    expect(locationTypeProblem('FLOOR', 'ROOM')).not.toBeNull();
  });
});
