// Were the 53 gene symbols really turned into money? For each one: is the prefix the code of a currency, and is the new text what the
// standard currency format writes for that amount? Uses the Unicode tables that come with Node. node money.mjs results/claims-genes.json
import { readFileSync, writeFileSync } from 'node:fs';
const path = process.argv[2];
const C = JSON.parse(readFileSync(path, 'utf8'));
// In ISO 4217 list three (withdrawn codes): Lesotho, loti, LSM, 426, May 1985. Unicode has no English name for it.
const WITHDRAWN = { LSM: 'Lesotho Loti (withdrawn 1985)' };
const names = new Intl.DisplayNames('en', { type: 'currency', fallback: 'none' });
C.currencies = Object.fromEntries(C.codes.map(([code]) => [code, names.of(code) ?? WITHDRAWN[code] ?? null]));
for (const [day, m] of Object.entries(C.money)) {
  m.exact = m.examples.filter(([now]) => {
    const [, code, value] = /^([A-Z]{3})\u00a0(.+)$/.exec(now);
    return now === new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'code', useGrouping: false }).format(Number(value));
  }).length;
  console.log(day, m.exact, 'of', m.examples.length, 'read exactly as the currency format writes them');
}
console.log(Object.values(C.currencies).filter(Boolean).length, 'of', C.codes.length, 'prefixes are currency codes');
writeFileSync(path, `${JSON.stringify(C, null, 1)}\n`);
