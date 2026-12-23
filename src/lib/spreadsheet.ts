import Papa from 'papaparse';
// The single-threaded build does not start blob: workers, which the site's Content-Security-Policy blocks.
import readXlsxFile from 'read-excel-file/universal-single-thread';

export interface SpreadsheetSheet {
  name: string;
  rows: unknown[][];
}

const hasValue = (cell: unknown) => cell !== null && cell !== undefined && cell !== '';

// Excel's plain "CSV" export on Windows is not UTF-8, so fall back when the bytes are not valid UTF-8.
function decodeCsv(data: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

/**
 * Reads every sheet of an .xlsx or .csv file as rows of cells, without blank rows.
 */
export async function readSpreadsheet(fileName: string, data: ArrayBuffer): Promise<SpreadsheetSheet[]> {
  if (fileName.toLowerCase().endsWith('.csv')) {
    // 'greedy' drops blank rows, which would otherwise also confuse the delimiter detection.
    const { data: rows } = Papa.parse<string[]>(decodeCsv(data), { skipEmptyLines: 'greedy' });
    return [{ name: 'Sheet1', rows }];
  }

  const sheets = await readXlsxFile(data);
  return sheets.map(({ sheet, data: rows }) => ({
    name: sheet,
    rows: rows.filter((row) => row.some(hasValue)),
  }));
}
