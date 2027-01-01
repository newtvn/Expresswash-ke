import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Input } from './input';

function Booking({ onValue, ...props }: { onValue: (value: string) => void; min?: string }) {
  const [value, setValue] = useState('2027-01-10');
  return (
    <form data-testid="form">
      <Input aria-label="Day" name="day" type="date" value={value} {...props} onChange={(event) => { setValue(event.target.value); onValue(event.target.value); }} />
    </form>
  );
}
const inForm = () => new FormData(screen.getByTestId<HTMLFormElement>('form')).get('day');

describe('DateInput', () => {
  it('shows the date in words and saves the day picked from the calendar', () => {
    const onValue = vi.fn();
    render(<Booking onValue={onValue} />);
    expect(screen.getByText('10 Jan 2027')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Open the calendar'));
    fireEvent.click(screen.getByRole('gridcell', { name: '15' }));
    expect(onValue).toHaveBeenCalledWith('2027-01-15');
    expect(inForm()).toBe('2027-01-15');
    expect(screen.getByText('15 Jan 2027')).toBeTruthy();
  });

  it('does not offer days before the minimum', () => {
    render(<Booking onValue={vi.fn()} min="2027-01-08" />);
    fireEvent.click(screen.getByLabelText('Open the calendar'));
    expect(screen.getByRole<HTMLButtonElement>('gridcell', { name: '7' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('gridcell', { name: '8' }).disabled).toBe(false);
  });

  it('can still be typed into', () => {
    const onValue = vi.fn();
    render(<Booking onValue={onValue} />);
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-02-03' } });
    expect(onValue).toHaveBeenCalledWith('2027-02-03');
    expect(screen.getByText('3 Feb 2027')).toBeTruthy();
  });
});
