import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../i18n/language';
import { CoverageDetails } from './CoverageDetails';

// Server rendering normally takes the English snapshot. Exercise the selected
// language with the real Studio dictionary and formatters in both cases.
vi.mock('../../i18n/language', async original => {
  const language = await original<typeof import('../../i18n/language')>();
  return {
    ...language,
    createCopy: (messages: Record<string, string>) => () => language.createCopy(messages).forLanguage(language.currentLanguage())
  };
});

afterEach(() => setLanguage('en'));

const generated = { total: 0, retained: 0, scheduled: 0, prepaid: 0 };
const coverage = {
  head: 12,
  grantEnd: 200,
  expires: 40,
  shared: 0,
  bytes: 32000,
  files: {
    audio: { total: 6, retained: 6, scheduled: 5, prepaid: 0 },
    cover: generated,
    metadata: { total: 1, retained: 1, scheduled: 1, prepaid: 1 }
  },
  all: { total: 7, retained: 7, scheduled: 6, prepaid: 1 },
  budget: {
    titles: 1,
    distinct: 7,
    until: Date.UTC(2027, 5, 30),
    first: { operations: 1, bytes: 4000 },
    later: { operations: 14, bytes: 64000 },
    reserve: { operations: 8, bytes: 40000 },
    reviewGrant: true
  }
};

it.each([
  ['en', 'Generated cover · no file to renew', 'Your storage budget'],
  ['fr', 'Pochette générée · aucun fichier à renouveler', 'Ton budget de stockage']
] as const)('explains generated artwork in %s without counting an extra file', (language, notice, budget) => {
  setLanguage(language);
  const html = renderToStaticMarkup(<CoverageDetails value={coverage} />);
  expect(html).toContain(notice);
  expect(html).not.toContain('0/0');
  expect(html).toContain('5/6');
  expect(html).toContain('1/1');
  expect(html).toContain(budget);
});

it('shows missing artwork as an incomplete file', () => {
  const files = { ...coverage.files, cover: { ...generated, total: 1 } };
  const value = { ...coverage, files, all: { ...coverage.all, total: 8 }, budget: null };
  const html = renderToStaticMarkup(<CoverageDetails value={value} />);
  expect(html).toContain('0/1');
  expect(html).not.toContain('Generated cover');
  expect(html).not.toContain('Your storage budget');
});
