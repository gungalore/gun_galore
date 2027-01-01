'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Category } from '@/lib/types';

/**
 * Two linked category dropdowns for the Sell flow.
 *
 * The old pill-drill-down is gone: on a phone it pushed the rest of the form
 * several screens down and did not match the quiet field styling of the
 * "How to list for free" guide. The committed value is still the leaf
 * category id (`onChange`), so category flags, attributes and payloads are
 * unchanged.
 */

interface Props {
  categories: Category[];
  value: string | null;
  onChange: (categoryId: string) => void;
  /** Only categories available for secondhand resale (as before). */
  secondhandOnly?: boolean;
}

export function CategoryPicker({
  categories,
  value,
  onChange,
  secondhandOnly = false,
}: Props) {
  const t = useTranslations('SellListing');
  const { parents, childrenByParent, byId } = useMemo(() => {
    const filtered = secondhandOnly
      ? categories.filter((c) => c.availableSecondhand)
      : categories;
    const parents = filtered
      .filter((c) => c.parentId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const childrenByParent = new Map<string, Category[]>();
    for (const c of filtered) {
      if (!c.parentId) continue;
      const arr = childrenByParent.get(c.parentId) ?? [];
      arr.push(c);
      childrenByParent.set(c.parentId, arr);
    }
    for (const arr of childrenByParent.values()) {
      arr.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    const byId = new Map<string, Category>();
    for (const c of categories) byId.set(c.id, c);
    return { parents, childrenByParent, byId };
  }, [categories, secondhandOnly]);

  const selectedNode = value ? byId.get(value) : null;
  const derivedParentId = selectedNode
    ? selectedNode.parentId ?? selectedNode.id
    : null;
  const [parentId, setParentId] = useState<string | null>(derivedParentId);

  // Relist/prefill can change the committed leaf after mount. Mirror its parent
  // into the first dropdown without clearing the saved value.
  useEffect(() => {
    setParentId(derivedParentId);
  }, [derivedParentId]);

  const children = parentId
    ? childrenByParent.get(parentId) ?? []
    : [];
  const selectedChildId =
    selectedNode && parentId && selectedNode.parentId === parentId
      ? selectedNode.id
      : '';

  function handleParentChange(nextParentId: string) {
    const next = nextParentId || null;
    setParentId(next);
    if (!next) {
      onChange('');
      return;
    }
    const kids = childrenByParent.get(next) ?? [];
    if (kids.length === 0) {
      // A top-level category with no children is its own leaf.
      onChange(next);
      return;
    }
    // Changing the top category always clears the old leaf: keeping a child
    // that is not in the newly chosen parent's list would leave the seller on
    // a misleading category (and stale category-specific requirements).
    onChange('');
  }

  return (
    <>
      <div className="sell-field sell-category-parent">
        <label className="sell-field-label" htmlFor="sell-category-parent">
          {t('fields.category')}
          <span className="sell-required-star">*</span>
        </label>
        <div className="sell-select-wrap">
          <select
            id="sell-category-parent"
            className="sell-select"
            value={parentId ?? ''}
            onChange={(e) => handleParentChange(e.target.value)}
          >
            <option value="">{t('categoryPicker.selectCategory')}</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="sell-field sell-category-child">
        <label className="sell-field-label" htmlFor="sell-category-child">
          {t('categoryPicker.subCategory')}
          <span className="sell-required-star">*</span>
        </label>
        <div className="sell-select-wrap">
          <select
            id="sell-category-child"
            className="sell-select"
            value={children.length === 0 && parentId ? parentId : selectedChildId}
            disabled={!parentId || children.length === 0}
            onChange={(e) => onChange(e.target.value)}
            aria-describedby="sell-category-help"
          >
            <option value="">
              {parentId
                ? t('categoryPicker.selectSubCategory')
                : t('categoryPicker.chooseFirst')}
            </option>
            {children.map((child) => (
              <option key={child.id} value={child.id}>
                {child.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}
