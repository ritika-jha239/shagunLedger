/* global describe, expect, it */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { makeFingerprint } from '../fingerprint';
import { normalizeName } from '../normalize';
import { suggestShagun } from '../suggest';

describe('fingerprint', () => {
  it.each([
    [undefined, 'wedding#gupta#2100'],
    [2, 'wedding#gupta#2100#2'],
    [3, 'wedding#gupta#2100#3'],
  ])('uses envelope number %s for key %s', (envelopeNumber, expected) => {
    expect(makeFingerprint('wedding', 'gupta', 2100, envelopeNumber)).toBe(expected);
  });
});

describe('suggestion', () => {
  it.each([
    [2100, 'match', 2101],
    [2101, 'match', 2101],
    [1100, 'more', 2101],
    [501, 'match', 501],
    [5100, 'match', 5101],
    [11000, 'match', 11001],
  ])('rounds ₹%i with preference %s to ₹%i', (amount, preference, expected) => {
    expect(suggestShagun(amount, preference)).toBe(expected);
  });
});

describe('alias normalization', () => {
  it.each([
    ['R.K. Gupta', 'rk gupta'],
    ['  rk gupta ', 'rk gupta'],
    ['Gupta ji', 'gupta'],
    ['Gupta uncle & family', 'gupta'],
    ['Sharma ji Meerut wale', 'sharma meerut'],
  ])('normalizes %j to %j', (name, expected) => {
    expect(normalizeName(name)).toBe(expected);
  });
});

describe('Indian rupee formatting', () => {
  // Exercise the actual private formatters without exporting them or loading Amplify.
  it.each([
    ['CountTab.tsx', 'indianNumber'],
    ['FamilySearch.tsx', 'amountFormat'],
  ])('%s formats 318400 as ₹3,18,400', (filename, formatterName) => {
    const text = readFileSync(new URL(`../../${filename}`, import.meta.url), 'utf8');
    const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const formatter = source.statements.find((statement) =>
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some((declaration) => declaration.name.getText(source) === formatterName),
    );
    const rupees = source.statements.find((statement) =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === 'rupees',
    );
    expect(formatter).toBeDefined();
    expect(rupees).toBeDefined();
    const code = ts.transpile(`${formatter.getText(source)}\n${rupees.getText(source)}\nrupees(318400)`);
    expect(runInNewContext(code)).toBe('₹3,18,400');
  });
});
