const REG_TYPES = ['Regular', 'Composition', 'Unregistered/Consumer'];
const DUTY_HEADS = ['CGST', 'SGST/UTGST', 'IGST', 'Cess'];

const text = (v, max = 200) =>
  (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
    // Control characters are illegal in XML and make Tally reject the import.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, max);
const oneLine = (v, max) => text(v, max).replace(/\s+/g, ' ');
const upper = (v, max) => oneLine(v, max).toUpperCase().replace(/ /g, '');

// Tally ignores case, spaces, dots and hyphens when it compares names:
// "A.B-C", "a b c" and "ABC" are all the same ledger.
export const nameKey = (s) => String(s).toLowerCase().replace(/[\s.\-]+/g, '');

// Returns { ledger, errors }. `errors` is keyed by field name so the form can show them in place.
export function cleanLedger(body, groups) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const group = groups.find((g) => g.name === oneLine(b.group));

  const ledger = {
    name: oneLine(b.name),
    alias: oneLine(b.alias),
    group: group?.name || '',
    mailingName: oneLine(b.mailingName),
    address: text(b.address, 1000).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join('\n'),
    country: oneLine(b.country) || 'India',
    state: oneLine(b.state),
    pincode: oneLine(b.pincode, 20),
    contactPerson: oneLine(b.contactPerson),
    mobile: oneLine(b.mobile, 20),
    email: oneLine(b.email),
    pan: upper(b.pan, 20),
    openingBalance: '0.00',
    openingType: b.openingType === 'Cr' ? 'Cr' : 'Dr',
  };

  if (!nameKey(ledger.name)) errors.name = 'Enter the ledger name';
  if (ledger.alias && nameKey(ledger.alias) === nameKey(ledger.name)) {
    errors.alias = 'Alias must be different from the name';
  }
  if (!group) errors.group = 'Select a group from the list';

  if (ledger.country === 'India' && ledger.pincode && !/^[1-9]\d{5}$/.test(ledger.pincode)) {
    errors.pincode = 'Pincode must be 6 digits';
  }
  if (ledger.mobile && !/^\+?[\d\s-]{7,16}$/.test(ledger.mobile)) errors.mobile = 'Enter a valid mobile number';
  if (ledger.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ledger.email)) errors.email = 'Enter a valid e-mail address';
  if (ledger.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(ledger.pan)) errors.pan = 'PAN looks like ABCDE1234F';

  const amount = oneLine(b.openingBalance, 40).replace(/,/g, '');
  if (amount) {
    if (/^\d{1,15}(\.\d{1,2})?$/.test(amount)) {
      const [whole, paise = ''] = amount.split('.');
      ledger.openingBalance = `${whole.replace(/^0+(?=\d)/, '')}.${paise.padEnd(2, '0')}`;
    } else {
      errors.openingBalance = 'Enter an amount such as 1500 or 1500.50';
    }
  }

  // Only keep the fields the chosen group actually shows.
  if (group?.kind === 'party') {
    ledger.billByBill = b.billByBill === true;
    ledger.creditDays = ledger.billByBill ? oneLine(b.creditDays, 10) : '';
    ledger.checkCreditDays = ledger.billByBill && b.checkCreditDays === true;
    if (ledger.creditDays && !/^\d{1,4}$/.test(ledger.creditDays)) errors.creditDays = 'Enter the number of days';

    ledger.registrationType = oneLine(b.registrationType) || 'Unregistered/Consumer';
    if (!REG_TYPES.includes(ledger.registrationType)) errors.registrationType = 'Select a registration type';
    ledger.gstin = ledger.registrationType === 'Unregistered/Consumer' ? '' : upper(b.gstin, 20);
    if (ledger.gstin) {
      if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$/.test(ledger.gstin)) {
        errors.gstin = 'GSTIN looks like 27ABCDE1234F1Z5';
      } else if (ledger.pan && !errors.pan && ledger.gstin.slice(2, 12) !== ledger.pan) {
        errors.gstin = 'GSTIN does not contain this PAN';
      }
    }
  }
  if (group?.kind === 'bank') {
    ledger.accountHolder = oneLine(b.accountHolder);
    ledger.accountNumber = upper(b.accountNumber, 40);
    ledger.ifsc = upper(b.ifsc, 20);
    ledger.bankName = oneLine(b.bankName);
    ledger.branch = oneLine(b.branch);
    if (ledger.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ledger.ifsc)) errors.ifsc = 'IFS code looks like SBIN0001234';
  }
  if (group?.kind === 'duty') {
    ledger.taxType = b.taxType === 'GST' ? 'GST' : 'Others';
    ledger.gstDutyHead = ledger.taxType === 'GST' ? oneLine(b.gstDutyHead) : '';
    if (ledger.taxType === 'GST' && !DUTY_HEADS.includes(ledger.gstDutyHead)) errors.gstDutyHead = 'Select a tax type';
    ledger.taxRate = oneLine(b.taxRate, 10);
    if (ledger.taxRate && !(/^\d{1,3}(\.\d{1,3})?$/.test(ledger.taxRate) && Number(ledger.taxRate) <= 100)) {
      errors.taxRate = 'Enter a percentage from 0 to 100';
    }
  }
  return { ledger, errors };
}
