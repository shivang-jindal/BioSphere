// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';

import { toSortOrder } from './appStore';

describe('toSortOrder', () => {
  it('keeps every supported sort, including priority', () => {
    expect(toSortOrder('name')).toBe('name');
    expect(toSortOrder('risk')).toBe('risk');
    expect(toSortOrder('priority')).toBe('priority');
  });

  it('falls back to name for unknown or missing values', () => {
    expect(toSortOrder('')).toBe('name');
    expect(toSortOrder(null)).toBe('name');
    expect(toSortOrder('danger')).toBe('name');
  });
});
