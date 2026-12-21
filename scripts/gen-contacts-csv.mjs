import { writeFileSync } from 'node:fs';
import xlsx from 'xlsx';

const excelPath = 'C:/Users/Administrator/.gemini/antigravity/brain/42c87ced-b56c-42a9-9550-c11a65b062c9/.user_uploaded/media_1794658129692_871aec88.xlsx';

const wb = xlsx.readFile(excelPath);
const sheet = wb.Sheets[wb.SheetNames[0]];
const rows = xlsx.utils.sheet_to_json(sheet);

// Valid statuses: Active, Inactive
function mapStatus() {
  return 'Active'; // No status field in source, default to Active
}

// Valid sources: Company record, Lead, Manual, Import
function mapSource(s) {
  return 'Import'; // All contacts from external import
}

function csvCell(val) {
  const v = String(val ?? '').replace(/"/g, '""');
  return '"' + v + '"';
}

// Filter out sample/test records
const filtered = rows.filter(r => {
  const name = String(r['Contact Name'] || '').toLowerCase();
  return !name.includes('(sample)') && !name.includes('test');
});

const mapped = filtered.map(r => {
  const fullName = [r['Salutation'], r['First Name'], r['Last Name']].filter(Boolean).join(' ').trim()
    || r['Contact Name'] || '';
  const location = [r['Mailing City'], r['Mailing State'], r['Mailing Country']].filter(Boolean).join(', ');

  return {
    name: fullName,
    company: r['Account Name'] || '',
    role: r['Title'] || '',
    email: r['Email'] || '',
    phone: r['Mobile'] || r['Phone'] || '',
    location: location,
    status: mapStatus(),
    source: mapSource(r['Lead Source']),
    tags: r['Tag'] || '',
    notes: [
      r['Description'] || '',
      r['Department'] ? 'Dept: ' + r['Department'] : '',
    ].filter(Boolean).join(' | ')
  };
});

const headers = ['name', 'company', 'role', 'email', 'phone', 'location', 'status', 'source', 'tags', 'notes'];
const lines = [headers.join(',')];
mapped.forEach(r => {
  lines.push(headers.map(h => csvCell(r[h])).join(','));
});

writeFileSync('./scripts/contacts-import.csv', lines.join('\r\n'), 'utf8');
console.log('Total rows in Excel:', rows.length);
console.log('After filtering samples:', filtered.length);
console.log('Written', mapped.length, 'rows to ./scripts/contacts-import.csv');

// Preview first 2
console.log('\nSample rows:');
mapped.slice(0, 2).forEach(r => console.log(JSON.stringify(r)));
