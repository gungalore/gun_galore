// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  ParcelMeasuringDiagram,
  type ParcelMeasurementsValue,
} from './parcel-measuring-diagram';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

const empty: ParcelMeasurementsValue = {
  weightKg: '',
  lengthCm: '',
  widthCm: '',
  heightCm: '',
};

function Harness() {
  const [value, setValue] = useState(empty);
  return (
    <>
      <ParcelMeasuringDiagram
        value={value}
        onChange={(field, next) =>
          setValue((current) => ({ ...current, [field]: next }))
        }
        idPrefix="test-parcel"
      />
      <output data-testid="parcel-value">{JSON.stringify(value)}</output>
    </>
  );
}

afterEach(cleanup);

describe('ParcelMeasuringDiagram', () => {
  it('renders one integrated drawing with text/decimal fields in the fixed order', () => {
    render(<Harness />);

    const inputs = screen.getAllByRole('textbox');
    expect(inputs.map((input) => input.getAttribute('aria-label'))).toEqual([
      'Packed weight (kg)',
      'Length (cm)',
      'Width (cm)',
      'Height (cm)',
    ]);
    expect(inputs.map((input) => input.getAttribute('type'))).toEqual([
      'text',
      'text',
      'text',
      'text',
    ]);
    expect(inputs.map((input) => input.getAttribute('inputmode'))).toEqual([
      'decimal',
      'decimal',
      'decimal',
      'decimal',
    ]);
    expect(screen.getByText('Length (cm)')).toBeTruthy();
    expect(screen.getByText('Width (cm)')).toBeTruthy();
    expect(screen.getByText('Height (cm)')).toBeTruthy();
    expect(document.querySelectorAll('svg')).toHaveLength(1);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('keeps comma-decimal sanitisation and the L/W/H (plus weight) mapping', () => {
    render(<Harness />);

    const weight = screen.getByLabelText('Packed weight (kg)');
    const length = screen.getByLabelText('Length (cm)');
    const width = screen.getByLabelText('Width (cm)');
    const height = screen.getByLabelText('Height (cm)');

    fireEvent.change(weight, { target: { value: '2,5 kg' } });
    fireEvent.change(length, { target: { value: '40,5' } });
    fireEvent.change(width, { target: { value: '30,25' } });
    fireEvent.change(height, { target: { value: '10,5' } });

    expect(
      JSON.parse(screen.getByTestId('parcel-value').textContent ?? '{}'),
    ).toEqual({
      weightKg: '2.5',
      lengthCm: '40.5',
      widthCm: '30.25',
      heightCm: '10.5',
    });
    expect((weight as HTMLInputElement).value).toBe('2.5');
    expect((length as HTMLInputElement).value).toBe('40.5');
    expect((width as HTMLInputElement).value).toBe('30.25');
    expect((height as HTMLInputElement).value).toBe('10.5');
  });
});
