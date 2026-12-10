// Excel export/import on exceljs — replaces the "xlsx" (SheetJS 0.18) package,
// which has unfixed prototype-pollution and ReDoS advisories.
//
// exceljs is loaded on demand (dynamic import) so it stays out of the main
// bundle; it is only fetched when someone actually exports or imports a sheet.

import { saveAs } from 'file-saver';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function loadExcelJs() {
  const mod: any = await import('exceljs');
  return mod.default ?? mod;
}

/** Header = keys in first-seen order across all rows (as SheetJS json_to_sheet did). */
function headerOf(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

/**
 * Saves `rows` as a one-sheet .xlsx. `footer` lines go below the data after a
 * blank row (used for the download-ID stamp).
 */
export async function exportRowsToXlsx(
  rows: Record<string, unknown>[],
  sheetName: string,
  fileName: string,
  footer: string[] = []
): Promise<void> {
  const ExcelJS = await loadExcelJs();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31) || 'Sheet1');
  const header = headerOf(rows);
  ws.addRow(header);
  for (const r of rows) ws.addRow(header.map((h) => (r[h] === undefined ? null : r[h])));
  if (footer.length) {
    ws.addRow([]);
    for (const line of footer) ws.addRow([line]);
  }
  const buf = await wb.xlsx.writeBuffer();
  saveAs(new Blob([buf], { type: XLSX_MIME }), fileName);
}

const MS_PER_DAY = 86_400_000;
const EXCEL_EPOCH_OFFSET = 25_569;

function plain(value: any): unknown {
  if (value === null || value === undefined || value === '') return undefined;
  if (value instanceof Date) return value.getTime() / MS_PER_DAY + EXCEL_EPOCH_OFFSET; // Excel serial, as SheetJS gave
  if (typeof value !== 'object') return value;
  if ('result' in value || 'formula' in value || 'sharedFormula' in value) return plain(value.result);
  if (Array.isArray(value.richText)) return value.richText.map((r: any) => r.text ?? '').join('');
  if ('hyperlink' in value) return value.text ?? value.hyperlink;
  if ('error' in value) return value.error;
  return String(value);
}

/**
 * First sheet of an .xlsx as objects keyed by the header row — same shape as
 * SheetJS sheet_to_json (dates as Excel serial numbers, empty cells omitted).
 */
export async function readXlsxRows(file: File): Promise<Record<string, unknown>[]> {
  const ExcelJS = await loadExcelJs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];

  const grid: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row: any) => {
    const cells: unknown[] = [];
    row.eachCell({ includeEmpty: false }, (cell: any, col: number) => { cells[col - 1] = plain(cell.value); });
    if (cells.some((c) => c !== undefined)) grid.push(cells);
  });
  if (!grid.length) return [];

  const header = grid[0].map((h) => (h === undefined ? null : String(h)));
  return grid.slice(1).map((cells) => {
    const obj: Record<string, unknown> = {};
    header.forEach((h, i) => { if (h !== null && cells[i] !== undefined) obj[h] = cells[i]; });
    return obj;
  });
}
