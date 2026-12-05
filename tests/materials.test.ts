import { describe, expect, it } from 'vitest';
import { FINISHES, type FinishCategory, type Style } from '../src/data';

const styleOptions = (category: FinishCategory, style: Style) =>
  FINISHES.filter((f) => f.category === category && !f.old && f.styles.includes(style));

describe('midcentury materials', () => {
  it('offers at least two wall finishes', () => {
    expect(styleOptions('wall', 'midcentury').length).toBeGreaterThanOrEqual(2);
  });

  it('offers at least two countertop finishes', () => {
    expect(styleOptions('counter', 'midcentury').length).toBeGreaterThanOrEqual(2);
  });
});
