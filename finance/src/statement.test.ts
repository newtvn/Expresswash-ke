import { describe, expect, it } from 'vitest';
import { readAmount, readDate, readStatement } from './statement';

describe('statements', () => {
  it('reads an M-Pesa statement with notes above the headings', () => {
    const { rows, skipped } = readStatement('Account Holder,Express\n\nReceipt No.,Completion Time,Details,Transaction Status,Paid In,Withdrawn,Balance\nABC123,31-12-2026 14:02:11,"Pay Bill, order 5","Completed","1,500.00",,"9,000.00"\nABD124,2026-12-31 15:00:00,Charge,Completed,,-55.00,8945\nTotal,,,,1500,55,\n');
    expect(rows).toEqual([
      { date: '2026-12-31', amount: 1500, description: 'Pay Bill, order 5', reference: 'ABC123' },
      { date: '2026-12-31', amount: -55, description: 'Charge', reference: 'ABD124' },
    ]);
    expect(skipped).toBe(1);
  });
  it('reads a bank file with one amount column and semicolons', () => {
    expect(readStatement('Date;Narration;Reference;Amount;Balance\n03/12/2026;Rent;CHQ 7;(20,000.00);1\n').rows).toEqual([{ date: '2026-12-03', amount: -20000, description: 'Rent', reference: 'CHQ 7' }]);
  });
  it('reads dates with the day first and refuses impossible ones', () => {
    expect(readDate('1 Dec 2026')).toBe('2026-12-01');
    expect(readDate('31/02/2026')).toBeNull();
  });
  it('reads amounts with a currency or a sign at the end', () => {
    expect(readAmount('KES 1,200.50')).toBe(1200.5);
    expect(readAmount('300-')).toBe(-300);
  });
  it('says so when the columns are missing', () => { expect(() => readStatement('a,b\n1,2')).toThrow(/heading row/); });
});
