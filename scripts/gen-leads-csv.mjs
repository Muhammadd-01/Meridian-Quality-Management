import { readFileSync, writeFileSync } from 'node:fs';
import xlsx from 'xlsx';

const excelPath = 'C:/Users/Administrator/.gemini/antigravity/brain/42c87ced-b56c-42a9-9550-c11a65b062c9/.user_uploaded/media_1794649953947_bd4758a8.xlsx';

const wb = xlsx.readFile(excelPath);
const sheet = wb.Sheets[wb.SheetNames[0]];
const rows = xlsx.utils.sheet_to_json(sheet);

// Valid sources: Website, Referral, LinkedIn, Facebook, Conference, Cold Call, Other
function mapSource(s) {
  if (!s) return 'Other';
  const src = String(s).trim().toLowerCase();
  if (src === 'cold call') return 'Cold Call';
  if (src === 'website' || src === 'web site') return 'Website';
  if (src.includes('referral') || src === 'employee referral') return 'Referral';
  if (src === 'linkedin') return 'LinkedIn';
  if (src === 'facebook' || src === 'google+') return 'Facebook';
  if (src === 'conference' || src.includes('seminar') || src.includes('partner')) return 'Conference';
  if (src === 'advertisement' || src === 'public relations') return 'Other';
  return 'Other';
}

// Valid statuses: New, Contacted, Qualified, Proposal, Won, Lost
function mapStatus(s) {
  if (!s) return 'New';
  const st = String(s).trim().toLowerCase();
  if (st === 'new') return 'New';
  if (st === 'contacted' || st === 'attempted to contact') return 'Contacted';
  if (st === 'qualified' || st === 'pre-qualified') return 'Qualified';
  if (st === 'proposal') return 'Proposal';
  if (st === 'won') return 'Won';
  if (st === 'lost') return 'Lost';
  if (st === 'active') return 'Contacted';
  if (st === 'not contacted') return 'New';
  return 'New';
}

function formatDate(d) {
  if (!d) return new Date().toISOString().slice(0, 10);
  const s = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function csvCell(val) {
  const v = String(val ?? '').replace(/"/g, '""');
  return '"' + v + '"';
}

const mapped = rows.map(r => ({
  contactName: [r['Salutation'], r['First Name'], r['Last Name']].filter(Boolean).join(' ').trim() || r['Lead Name'] || '',
  company: r['Company'] || '',
  email: r['Email'] || '',
  phone: r['Mobile'] || r['Phone'] || '',
  source: mapSource(r['Lead Source']),
  status: mapStatus(r['Lead Status']),
  assignedTo: r['Lead Owner'] || '',
  dealValue: 0,
  lastContact: formatDate(r['Last Activity Time'] || r['Modified Time']),
  notes: [
    r['Title'] ? 'Title: ' + r['Title'] : '',
    r['Description'] || '',
    r['Reference No'] ? 'Ref: ' + r['Reference No'] : '',
    r['City'] ? 'City: ' + r['City'] : '',
    r['Country'] ? 'Country: ' + r['Country'] : '',
  ].filter(Boolean).join(' | ')
}));

const headers = ['contactName', 'company', 'email', 'phone', 'source', 'status', 'assignedTo', 'dealValue', 'lastContact', 'notes'];
const lines = [headers.join(',')];
mapped.forEach(r => {
  lines.push(headers.map(h => csvCell(r[h])).join(','));
});

const outPath = './scripts/leads-import.csv';
writeFileSync(outPath, lines.join('\r\n'), 'utf8');
console.log('Written', mapped.length, 'rows to', outPath);
console.log('Unique Lead Statuses found:', [...new Set(rows.map(r => r['Lead Status']))].join(', '));
console.log('Unique Lead Sources found:', [...new Set(rows.map(r => r['Lead Source']))].join(', '));
