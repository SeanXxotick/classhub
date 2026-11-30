import { describe, expect, it } from 'vitest';
import { extractCourseCodes, matchCourseByName } from './courseMatch';

const G2_COURSES = [
  { id: 'c_gt', name: 'Graph Theory and Applications, MAT 306' },
  { id: 'c_em', name: 'The Entrepreneurial Mind, SSP 101D*' },
  { id: 'c_th', name: 'Thesis l, MAT 399c' },
  { id: 'c_ra', name: 'Real Analysis, MAT 308' },
  { id: 'c_mm', name: 'Mathematical Modeling, MAT 305' },
  { id: 'c_at', name: 'Automata Theory and Formal Languages, MCS 307' },
];

const IT_COURSES = [
  { id: 's4', name: 'IT307D - Specialization 4' },
  { id: 's5', name: 'IT308D - Specialization 5' },
  { id: 'ias', name: 'IT 309 - IAS' },
];

describe('extractCourseCodes', () => {
  it('extracts standard course codes with or without spaces/hyphens', () => {
    expect(extractCourseCodes('Graph Theory and Applications, MAT 306')).toEqual(['mat306']);
    expect(extractCourseCodes('The Entrepreneurial Mind, SSP 101D*')).toEqual(['ssp101d']);
    expect(extractCourseCodes('IT308D - Specialization 5')).toEqual(['it308d']);
  });
});

describe('matchCourseByName', () => {
  it('matches identical or differently formatted course names', () => {
    expect(matchCourseByName('Graph Theory and Applications, MAT 306', G2_COURSES)).toBe('c_gt');
    expect(matchCourseByName('MAT 306 - Graph Theory', G2_COURSES)).toBe('c_gt');
    expect(matchCourseByName('Real Analysis', G2_COURSES)).toBe('c_ra');
    expect(matchCourseByName('Automata Theory & Formal Languages', G2_COURSES)).toBe('c_at');
    expect(matchCourseByName('Entrepreneurial Mind', G2_COURSES)).toBe('c_em');
  });

  it('does not mismatch courses with different course codes or numbers', () => {
    expect(matchCourseByName('IT307D - Specialization 4', IT_COURSES)).toBe('s4');
    expect(matchCourseByName('IT308D - Specialization 5', IT_COURSES)).toBe('s5');
    expect(matchCourseByName('Specialization 4', IT_COURSES)).toBe('s4');
    expect(matchCourseByName('Specialization 6', IT_COURSES)).toBe('');
    expect(matchCourseByName('MAT 999 - Real Analysis', G2_COURSES)).toBe('');
  });

  it('returns empty string when nothing matches or source is blank', () => {
    expect(matchCourseByName('', G2_COURSES)).toBe('');
    expect(matchCourseByName('Physical Education', G2_COURSES)).toBe('');
  });
});
