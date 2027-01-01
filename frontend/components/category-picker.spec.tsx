// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from '@/lib/types';
import { CategoryPicker } from './category-picker';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

const category = (partial: Partial<Category> & Pick<Category, 'id' | 'name' | 'parentId'>) =>
  ({
    slug: partial.id,
    isFirearm: false,
    publicVisible: true,
    requiresLicence: false,
    availableSecondhand: true,
    availableNewStore: true,
    crossSellEligible: false,
    collectionOnly: false,
    requiresPapers: false,
    showTestedWorkingAttestation: false,
    isExperience: false,
    isActive: true,
    sortOrder: 0,
    ...partial,
  }) as Category;

const parents = [
  category({ id: 'camping', name: 'Camping & Outdoor', parentId: null, sortOrder: 1 }),
  category({ id: 'optics', name: 'Optics', parentId: null, sortOrder: 2 }),
];
const children = [
  category({ id: 'tents', name: 'Tents', parentId: 'camping', sortOrder: 1 }),
  category({ id: 'packs', name: 'Backpacks & Hiking Packs', parentId: 'camping', sortOrder: 2 }),
  category({ id: 'scopes', name: 'Scopes', parentId: 'optics', sortOrder: 1 }),
];

describe('CategoryPicker dropdowns', () => {
  it('keeps sub-category disabled until a category is selected', () => {
    render(<CategoryPicker categories={[...parents, ...children]} value={null} onChange={() => {}} secondhandOnly />);

    const parent = screen.getByRole('combobox', { name: /^Category/ });
    const child = screen.getByRole('combobox', { name: /^Sub-category/ });
    expect(parent).toHaveValue('');
    expect(child).toBeDisabled();
    expect(child).toHaveDisplayValue('Choose a category first');

    fireEvent.change(parent, { target: { value: 'camping' } });

    expect(parent).toHaveValue('camping');
    expect(child).toBeEnabled();
    expect(child).toHaveDisplayValue('Select a sub-category');
    expect(Array.from(child.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'Select a sub-category',
      'Tents',
      'Backpacks & Hiking Packs',
    ]);
  });

  it('commits the selected child and clears it when the parent changes', () => {
    const onChange = vi.fn();
    render(<CategoryPicker categories={[...parents, ...children]} value={null} onChange={onChange} secondhandOnly />);

    const parent = screen.getByRole('combobox', { name: /^Category/ });
    const child = screen.getByRole('combobox', { name: /^Sub-category/ });

    fireEvent.change(parent, { target: { value: 'camping' } });
    expect(onChange).toHaveBeenLastCalledWith('');

    fireEvent.change(child, { target: { value: 'packs' } });
    expect(onChange).toHaveBeenLastCalledWith('packs');

    fireEvent.change(parent, { target: { value: 'optics' } });
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(child).toHaveDisplayValue('Select a sub-category');
    expect(Array.from(child.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'Select a sub-category',
      'Scopes',
    ]);
  });

  it('derives both dropdowns from a saved leaf category', () => {
    render(<CategoryPicker categories={[...parents, ...children]} value="packs" onChange={() => {}} secondhandOnly />);

    expect(screen.getByRole('combobox', { name: /^Category/ })).toHaveValue('camping');
    expect(screen.getByRole('combobox', { name: /^Sub-category/ })).toHaveValue('packs');
    expect(screen.getByRole('combobox', { name: /^Sub-category/ })).toBeEnabled();
  });
});
