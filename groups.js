// Tally's 28 predefined groups. Used until the connector uploads the company's real list.
const P = 'Primary';
export const DEFAULT_GROUPS = [
  ['Bank Accounts', 'Current Assets'],
  ['Bank OD A/c', 'Loans (Liability)'],
  ['Branch / Divisions', P],
  ['Capital Account', P],
  ['Cash-in-Hand', 'Current Assets'],
  ['Current Assets', P],
  ['Current Liabilities', P],
  ['Deposits (Asset)', 'Current Assets'],
  ['Direct Expenses', P],
  ['Direct Incomes', P],
  ['Duties & Taxes', 'Current Liabilities'],
  ['Fixed Assets', P],
  ['Indirect Expenses', P],
  ['Indirect Incomes', P],
  ['Investments', P],
  ['Loans & Advances (Asset)', 'Current Assets'],
  ['Loans (Liability)', P],
  ['Misc. Expenses (ASSET)', P],
  ['Provisions', 'Current Liabilities'],
  ['Purchase Accounts', P],
  ['Reserves & Surplus', 'Capital Account'],
  ['Sales Accounts', P],
  ['Secured Loans', 'Loans (Liability)'],
  ['Stock-in-Hand', 'Current Assets'],
  ['Sundry Creditors', 'Current Liabilities'],
  ['Sundry Debtors', 'Current Assets'],
  ['Suspense A/c', P],
  ['Unsecured Loans', 'Loans (Liability)'],
].map(([name, parent]) => ({ name, parent }));

const KINDS = {
  'Sundry Debtors': 'party',
  'Sundry Creditors': 'party',
  'Bank Accounts': 'bank',
  'Bank OD A/c': 'bank',
  'Duties & Taxes': 'duty',
};
const CREDIT_ROOTS = new Set([
  'Capital Account', 'Current Liabilities', 'Loans (Liability)',
  'Direct Incomes', 'Indirect Incomes', 'Sales Accounts',
]);

// Adds `kind` (which extra fields the form shows) and `nature` (default Dr/Cr).
// Both are inherited, so a custom group under Sundry Debtors behaves like a debtor.
export function describeGroups(groups) {
  const parentOf = new Map(groups.map((g) => [g.name, g.parent]));
  return groups.map((g) => {
    const chain = [];
    for (let n = g.name; parentOf.has(n) && !chain.includes(n); n = parentOf.get(n)) chain.push(n);
    return {
      ...g,
      kind: KINDS[chain.find((n) => KINDS[n])] || 'general',
      nature: chain.some((n) => CREDIT_ROOTS.has(n)) ? 'Cr' : 'Dr',
    };
  });
}
