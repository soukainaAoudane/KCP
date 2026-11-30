import { describe, expect, it } from 'vitest';
import { BASE_KNOWLEDGE_CATEGORIES, DEFAULT_TEMPLATES, categoriesForOrgType } from '../src/templates.js';

describe('default templates', () => {
  it('provide one template per segment with 7 specific categories', () => {
    expect(DEFAULT_TEMPLATES.map((t) => t.orgType).sort()).toEqual(['ASSOCIATION', 'COMPANY']);
    for (const t of DEFAULT_TEMPLATES) expect(t.categories).toHaveLength(7);
  });
  it('only reference categories declared by their own template', () => {
    for (const t of DEFAULT_TEMPLATES) {
      for (const item of t.items) expect(t.categories).toContain(item.category);
    }
  });
  it('every category of a template has at least one item', () => {
    for (const t of DEFAULT_TEMPLATES) {
      for (const category of t.categories) {
        expect(t.items.some((i) => i.category === category)).toBe(true);
      }
    }
  });
  it('have unique keys and at least one mandatory item', () => {
    expect(new Set(DEFAULT_TEMPLATES.map((t) => t.key)).size).toBe(DEFAULT_TEMPLATES.length);
    for (const t of DEFAULT_TEMPLATES) expect(t.items.some((i) => i.isMandatory)).toBe(true);
  });
  it('knowledge categories combine generic and segment categories without duplicates', () => {
    for (const type of ['ASSOCIATION', 'COMPANY'] as const) {
      const list = categoriesForOrgType(type);
      expect(list.length).toBe(BASE_KNOWLEDGE_CATEGORIES.length + 7);
      expect(new Set(list).size).toBe(list.length);
    }
  });
});
