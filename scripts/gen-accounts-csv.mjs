import { writeFileSync } from 'node:fs';
import xlsx from 'xlsx';

const excelPath = 'C:/Users/Administrator/.gemini/antigravity/brain/42c87ced-b56c-42a9-9550-c11a65b062c9/.user_uploaded/media_1794828083844_4f83c9b8.xlsx';

const wb = xlsx.readFile(excelPath);
const sheet = wb.Sheets[wb.SheetNames[0]];
const rows = xlsx.utils.sheet_to_json(sheet);

// Valid categories: Enterprise, Mid-Market, SMB
function mapCategory(industry, employees) {
  const emp = parseInt(employees) || 0;
  const ind = String(industry || '').toLowerCase();
  if (ind.includes('large enterprise') || emp > 1000) return 'Enterprise';
  if (ind.includes('small') || ind.includes('freelance') || emp < 50) return 'SMB';
  if (emp >= 50 && emp <= 1000) return 'Mid-Market';
  return 'Enterprise';
}

// Valid relationships: Customer, Partner, Supplier, Prospect
function mapRelationship(type) {
  if (!type) return 'Prospect';
  const t = String(type).trim().toLowerCase();
  if (t.includes('customer') || t.includes('client')) return 'Customer';
  if (t.includes('partner')) return 'Partner';
  if (t.includes('supplier') || t.includes('vendor')) return 'Supplier';
  return 'Prospect';
}

function mapIndustry(ind) {
  if (!ind || String(ind).trim() === '') return 'Other';
  const i = String(ind).trim();
  // Normalize verbose industry names to cleaner labels
  const map = {
    'large enterprise': 'Large Enterprise',
    'small/medium enterprise': 'SME',
    'manufacturing': 'Manufacturing',
    'construction': 'Construction',
    'heavy and civil engineering construction': 'Construction',
    'specialty trade contractors': 'Construction',
    'food manufacturing': 'Food & Beverage',
    'plastics and rubber products manufacturing': 'Manufacturing',
    'transportation and warehousing': 'Transportation',
    'service provider': 'Services',
    'storage service provider': 'Services',
    'other information services': 'Technology',
    'data/telecom oem': 'Technology',
    'erp (enterprise resource planning)': 'Technology',
    'freelance consultant': 'Consulting',
  };
  return map[i.toLowerCase()] || i;
}

function csvCell(val) {
  const v = String(val ?? '').replace(/"/g, '""');
  return '"' + v + '"';
}

// Filter out obvious sample/test records
const filtered = rows.filter(r => {
  const name = String(r['Account Name'] || '').toLowerCase();
  return !name.includes('(sample)') && !name.includes('test account');
});

const mapped = filtered.map(r => ({
  name: r['Account Name'] || '',
  industry: mapIndustry(r['Industry']),
  category: mapCategory(r['Industry'], r['Employees']),
  relationship: mapRelationship(r['Account Type']),
  email: '',   // Accounts in Zoho rarely have a direct email
  phone: r['Phone'] || '',
  location: [r['Billing City'], r['Billing State']].filter(Boolean).join(', '),
  country: r['Billing Country'] || '',
  contactPerson: '',
  contactRole: '',
  activeDeals: 0,
  totalSpent: parseFloat(r['Annual Revenue']) || 0,
  notes: [
    r['Description'] || '',
    r['Website'] ? 'Website: ' + r['Website'] : '',
    r['Employees'] ? 'Employees: ' + r['Employees'] : '',
    r['Account Owner'] ? 'Owner: ' + r['Account Owner'] : '',
  ].filter(Boolean).join(' | ')
}));

const headers = ['name','industry','category','relationship','email','phone','location','country','contactPerson','contactRole','activeDeals','totalSpent','notes'];
const lines = [headers.join(',')];
mapped.forEach(r => {
  lines.push(headers.map(h => csvCell(r[h])).join(','));
});

writeFileSync('./scripts/accounts-import.csv', lines.join('\r\n'), 'utf8');
console.log('Total rows in Excel:', rows.length);
console.log('After filtering:', filtered.length);
console.log('Written to ./scripts/accounts-import.csv');

// Distribution
const cats = {}, rels = {};
mapped.forEach(r => {
  cats[r.category] = (cats[r.category]||0)+1;
  rels[r.relationship] = (rels[r.relationship]||0)+1;
});
console.log('Category distribution:', JSON.stringify(cats));
console.log('Relationship distribution:', JSON.stringify(rels));
