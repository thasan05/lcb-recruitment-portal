import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { readSpreadsheet } = await import('../src/lib/spreadsheet.ts');

const toArrayBuffer = (bytes) => new Uint8Array(bytes).buffer;
const csv = (text) => toArrayBuffer(new TextEncoder().encode(text));

describe('Spreadsheet import', () => {
  it('should read every sheet of an .xlsx file and skip blank rows', async () => {
    const file = await readFile(new URL('./fixtures/sample-candidates.xlsx', import.meta.url));
    const sheets = await readSpreadsheet('Sample-Candidates.XLSX', toArrayBuffer(file));

    assert.deepEqual(sheets.map((sheet) => sheet.name), ['Notes', 'Form Responses 1']);

    const { rows } = sheets[1];
    assert.equal(rows.length, 4, 'Header and three candidates, without the blank row');
    assert.deepEqual(rows[0].slice(0, 3), ['Timestamp', 'Username', 'Full Name :']);
    assert.deepEqual(rows[1].slice(1, 4), ['sample.candidate1@example.com', 'Sample Candidate 1', 1001]);
    assert.equal(rows[2][2], 'নমুনা প্রার্থী ২', 'Bangla names must survive');
    assert.equal(rows[3][1], 'sample.candidate3@example.com');
    assert.equal(rows[3][2] ?? '', '', 'An empty cell reads as empty');
  });

  it('should read quoted cells, a byte order mark and blank lines in a .csv file', async () => {
    const [sheet] = await readSpreadsheet(
      'export.csv',
      csv('\uFEFFUsername,Full Name\r\nsample.candidate1@example.com,"Candidate, Sample"\r\n\r\n,\r\nsample.candidate2@example.com,নমুনা\r\n')
    );

    assert.deepEqual(sheet.rows, [
      ['Username', 'Full Name'],
      ['sample.candidate1@example.com', 'Candidate, Sample'],
      ['sample.candidate2@example.com', 'নমুনা'],
    ]);
  });

  it('should read a .csv file with semicolons, and one that is not UTF-8', async () => {
    const [semicolons] = await readSpreadsheet('a.csv', csv('Email;Name\nsample@example.com;Sample\n'));
    assert.deepEqual(semicolons.rows[1], ['sample@example.com', 'Sample']);

    const latin = toArrayBuffer(Buffer.from('Email,Name\nsample@example.com,Zoë Sample\n', 'latin1'));
    const [ansi] = await readSpreadsheet('b.csv', latin);
    assert.deepEqual(ansi.rows[1], ['sample@example.com', 'Zoë Sample']);
  });

  it('should reject a file that is not really an .xlsx file', async () => {
    await assert.rejects(readSpreadsheet('fake.xlsx', csv('not a workbook')));
  });
});
