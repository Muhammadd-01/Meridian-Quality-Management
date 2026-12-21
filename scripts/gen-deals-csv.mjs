import { writeFileSync } from 'node:fs';
import xlsx from 'xlsx';

const excelPath = 'C:/Users/Administrator/.gemini/antigravity/brain/42c87ced-b56c-42a9-9550-c11a65b062c9/.user_uploaded/media_1794657405445_f00c0f9f.xlsx';

const wb = xlsx.readFile(excelPath);
const sheet = wb.Sheets[wb.SheetNames[0]];
const rows = xlsx.utils.sheet_to_json(sheet);

// Valid stages: Lead, Qualified, Proposal, Negotiation, Closed Won, Closed Lost
function mapStage(s) {
  if (!s) return 'Lead';
  const st = String(s).trim().toLowerCase();
  if (st === 'lead') return 'Lead';
  if (st === 'qualified') return 'Qualified';
  if (st === 'proposal') return 'Proposal';
  if (st === 'negotiation') return 'Negotiation';
  if (st === 'closed won' || st === 'awarded') return 'Closed Won';
  if (st === 'closed lost' || st === 'closed lost to competition') return 'Closed Lost';
  if (st === 'in process') return 'Proposal';
  return 'Lead';
}

// Valid statuses: Active, Won, Lost, At Risk
function mapStatus(stage) {
  const s = String(stage).trim().toLowerCase();
  if (s === 'closed won' || s === 'awarded') return 'Won';
  if (s.includes('closed lost')) return 'Lost';
  if (s === 'in process' || s === 'proposal' || s === 'negotiation') return 'Active';
  return 'Active';
}

function formatDate(d) {
  if (!d) return '';
  const s = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return '';
}

function csvCell(val) {
  const v = String(val ?? '').replace(/"/g, '""');
  return '"' + v + '"';
}

const mapped = rows.map(r => ({
  name: r['Deal Name'] || '',
  company: r['Account Name'] || '',
  contact: r['Contact Name'] || '',
  owner: r['Deal Owner'] || '',
  value: parseFloat(r['Amount']) || 0,
  stage: mapStage(r['Stage']),
  probability: parseInt(r['Probability (%)']) || 10,
  expectedClose: formatDate(r['Closing Date']),
  status: mapStatus(r['Stage']),
  tags: r['Type'] ? r['Type'] : '',
  notes: [
    r['Description'] || '',
    r['Next Step'] ? 'Next Step: ' + r['Next Step'] : '',
    r['Reference No'] ? 'Ref: ' + r['Reference No'] : '',
    r['Reason For Loss'] ? 'Loss Reason: ' + r['Reason For Loss'] : '',
  ].filter(Boolean).join(' | ')
}));

const headers = ['name', 'company', 'contact', 'owner', 'value', 'stage', 'probability', 'expectedClose', 'status', 'tags', 'notes'];
const lines = [headers.join(',')];
mapped.forEach(r => {
  lines.push(headers.map(h => csvCell(r[h])).join(','));
});

writeFileSync('./scripts/deals-import.csv', lines.join('\r\n'), 'utf8');
console.log('Written', mapped.length, 'rows to ./scripts/deals-import.csv');
console.log('Stage distribution:');
const stageCounts = {};
mapped.forEach(r => { stageCounts[r.stage] = (stageCounts[r.stage] || 0) + 1; });
Object.entries(stageCounts).forEach(([k, v]) => console.log(' ', k, ':', v));
