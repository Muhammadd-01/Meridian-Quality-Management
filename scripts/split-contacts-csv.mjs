import { readFileSync, writeFileSync } from 'node:fs';

const csv = readFileSync('./scripts/contacts-import.csv', 'utf8');
const lines = csv.split('\r\n');
const header = lines[0];
const dataLines = lines.slice(1).filter(l => l.trim() !== '');

console.log('Total data rows:', dataLines.length);

// Chunk 1: rows 1-500
const chunk1 = [header, ...dataLines.slice(0, 500)].join('\r\n');
writeFileSync('./scripts/contacts-import-part1.csv', chunk1, 'utf8');
console.log('Part 1: rows 1-500 written');

// Chunk 2: rows 501-end
const chunk2 = [header, ...dataLines.slice(500)].join('\r\n');
writeFileSync('./scripts/contacts-import-part2.csv', chunk2, 'utf8');
console.log('Part 2: rows 501-' + dataLines.length + ' written (' + dataLines.slice(500).length + ' rows)');
