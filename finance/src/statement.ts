export interface StatementRow { date: string; amount: number; description: string; reference: string }

/** Reads one CSV row at a time, with quotes, and with commas, semicolons or tabs. */
export function parseCsv(text: string): string[][] {
  const first = text.slice(0, 4000);
  const count = (mark: string) => first.split(mark).length;
  const mark = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === mark) { row.push(cell.trim()); cell = ''; }
    else if (char === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((cells) => cells.some(Boolean));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Kenyan statements write the day first. */
export function readDate(value: string): string | null {
  const text = value.trim();
  let parts = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  let year: number; let month: number; let date: number;
  if (parts) [year, month, date] = parts.slice(1).map(Number);
  else if ((parts = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) [date, month, year] = parts.slice(1).map(Number);
  else if ((parts = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})/))) {
    date = Number(parts[1]); month = MONTHS.indexOf(parts[2].toLowerCase()) + 1; year = Number(parts[3]);
  } else return null;
  if (year < 100) year += 2000;
  const real = new Date(Date.UTC(year, month - 1, date));
  return real.getUTCMonth() === month - 1 && real.getUTCDate() === date ? real.toISOString().slice(0, 10) : null;
}

export function readAmount(value = ''): number {
  const text = value.replace(/[A-Za-z\s,]/g, '');
  const negative = /^\(.*\)$/.test(text) || /-$/.test(text) || text.startsWith('-') || /\bdr\b/i.test(value);
  const number = Number(text.replace(/[()-]/g, ''));
  return Number.isFinite(number) ? (negative ? -number : number) : 0;
}

const HEADS: Record<string, RegExp> = {
  date: /date|completion time|initiation time|^time$/i,
  credit: /credit|paid in|money in|deposit/i,
  debit: /debit|withdrawn|paid out|money out|withdrawal/i,
  amount: /amount|^value$/i,
  reference: /receipt|reference|^ref|transaction id|confirmation|cheque/i,
  description: /description|details|narrat|particulars|customer|payee/i,
};

/** Finds the heading row, so a statement can be used as it was downloaded. */
export function readStatement(text: string): { rows: StatementRow[]; skipped: number } {
  const all = parseCsv(text.replace(/^\uFEFF/, ''));
  const find = (cells: string[], name: string) => cells.findIndex((cell) => HEADS[name].test(cell) && !(name === 'amount' && /balance/i.test(cell)) && !(name === 'date' && /value date/i.test(cell) && cells.some((other) => /^(transaction |posting )?date$/i.test(other))));
  const head = all.findIndex((cells) => find(cells, 'date') >= 0 && (find(cells, 'amount') >= 0 || find(cells, 'credit') >= 0 || find(cells, 'debit') >= 0));
  if (head < 0) throw new Error('We could not find the columns. The file needs a heading row with a date and an amount.');
  const at = Object.fromEntries(Object.keys(HEADS).map((name) => [name, find(all[head], name)]));
  const split = at.credit >= 0 || at.debit >= 0;
  let skipped = 0;
  const rows: StatementRow[] = [];
  for (const cells of all.slice(head + 1)) {
    const date = readDate(cells[at.date] ?? '');
    const amount = split ? Math.abs(readAmount(cells[at.credit])) - Math.abs(readAmount(cells[at.debit])) : readAmount(cells[at.amount]);
    if (!date || !amount) { skipped += 1; continue; }
    rows.push({ date, amount: Math.round(amount * 100) / 100, description: cells[at.description] ?? '', reference: cells[at.reference] ?? '' });
  }
  if (!rows.length) throw new Error('No payments were found in this file.');
  return { rows, skipped };
}
