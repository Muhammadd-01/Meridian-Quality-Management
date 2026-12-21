// import-leads.mjs
// Reads the uploaded Leads Excel file and posts the rows to the API batch endpoint.
import fs from 'node:fs';
import path from 'node:path';
import xlsx from 'xlsx';
import fetch from 'node-fetch';

// Absolute path to the uploaded Excel file (outside the repo)
const excelPath = 'C:/Users/Administrator/.gemini/antigravity/brain/42c87ced-b56c-42a9-9550-c11a65b062c9/.user_uploaded/media_1794649953947_bd4758a8.xlsx';

if (!fs.existsSync(excelPath)) {
  console.error('Leads Excel file not found:', excelPath);
  process.exit(1);
}

const workbook = xlsx.readFile(excelPath);
const sheetName = workbook.SheetNames[0];
const sheet = workbook.Sheets[sheetName];
const rows = xlsx.utils.sheet_to_json(sheet);

// Assuming the API expects an array of lead objects matching column names.
const payload = {
  upsert: rows,
  delete: []
};

const apiUrl = process.env.VITE_API_PROXY || 'http://localhost:5080';
const endpoint = `${apiUrl}/api/leads/batch`;

(async () => {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const text = await res.text();
    console.log('Response status:', res.status);
    console.log('Response body:', text);
  } catch (e) {
    console.error('Error posting leads:', e);
    process.exit(1);
  }
})();
