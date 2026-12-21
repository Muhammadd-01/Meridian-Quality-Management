import fs from 'node:fs';
import xlsx from 'xlsx';

const excelPath = 'C:/Users/Administrator/.gemini/antigravity/brain/42c87ced-b56c-42a9-9550-c11a65b062c9/.user_uploaded/media_1794828083844_4f83c9b8.xlsx';

async function main() {
  console.log('1. Logging in to get token...');
  const loginRes = await fetch('http://localhost:5080/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'amnanihal21@gmail.com', password: 'amnaan_160505' })
  });
  if (!loginRes.ok) {
    console.error('Login failed:', loginRes.status, await loginRes.text());
    process.exit(1);
  }
  const loginData = await loginRes.json();
  const token = loginData.accessToken;
  console.log('Logged in successfully!');

  console.log('2. Reading accounts Excel file...');
  const wb = xlsx.readFile(excelPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = xlsx.utils.sheet_to_json(sheet);
  console.log('Total raw rows:', rawRows.length);

  function mapCategory(industry, employees) {
    const emp = parseInt(employees) || 0;
    const ind = String(industry || '').toLowerCase();
    if (ind.includes('large enterprise') || emp > 1000) return 'Enterprise';
    if (ind.includes('small') || ind.includes('freelance') || emp < 50) return 'SMB';
    if (emp >= 50 && emp <= 1000) return 'Mid-Market';
    return 'Enterprise';
  }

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

  const validRows = [];
  for (const r of rawRows) {
    const name = String(r['Account Name'] || '').trim();
    if (!name || name.toLowerCase().includes('(sample)')) continue;

    validRows.push({
      name,
      industry: mapIndustry(r['Industry']),
      category: mapCategory(r['Industry'], r['Employees']),
      relationship: mapRelationship(r['Account Type']),
      email: r['Email'] ? String(r['Email']).trim() : null,
      phone: r['Phone'] ? String(r['Phone']).trim() : null,
      location: [r['Billing City'], r['Billing State']].filter(Boolean).join(', ') || null,
      country: r['Billing Country'] ? String(r['Billing Country']).trim() : null,
      contactPerson: null,
      contactRole: null,
      activeDeals: 0,
      totalSpent: parseFloat(r['Annual Revenue']) || 0,
    });
  }

  console.log('Prepared accounts to upsert:', validRows.length);

  // Chunk in batches of 300 (under 500 limit)
  const batchSize = 300;
  for (let i = 0; i < validRows.length; i += batchSize) {
    const chunk = validRows.slice(i, i + batchSize);
    console.log(`Sending batch ${i + 1} to ${i + chunk.length}...`);
    const batchRes = await fetch('http://localhost:5080/api/accounts/batch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        upsert: chunk,
        delete: []
      })
    });

    if (!batchRes.ok) {
      console.error('Batch failed:', batchRes.status, await batchRes.text());
      process.exit(1);
    }
    const batchData = await batchRes.json();
    console.log(`Batch success! Upserted: ${batchData.upserted?.length || 0}`);
  }

  console.log('3. Verifying total accounts in API...');
  const countRes = await fetch('http://localhost:5080/api/accounts?limit=1', {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const totalCount = countRes.headers.get('x-total-count');
  console.log('Total accounts in database (x-total-count):', totalCount);
}

main().catch(console.error);
