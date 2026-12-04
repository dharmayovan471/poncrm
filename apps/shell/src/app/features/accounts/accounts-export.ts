/**
 * CSV download for Accounts reports. A UTF-8 BOM makes Excel open it with the
 * ₹ sign and Tamil/Indian names intact; amounts go out as plain numbers so
 * Excel can total them.
 */
export type CsvCell = string | number | null | undefined;

export function downloadCsv(fileName: string, rows: CsvCell[][]): void {
  const esc = (v: CsvCell) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** A money string as a number for the spreadsheet (no grouping, 2 decimals). */
export const num = (v: string | number | null | undefined): number => Math.round(Number(v ?? 0) * 100) / 100;
