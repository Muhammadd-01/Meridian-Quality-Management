import React, { useMemo } from 'react';
import useCollection from '../../../hooks/useCollection';
import { SelectDropdown } from './DealFormModal';

/**
 * Customer segment for a deal, chosen from the segments on the Customer Segments page.
 * The deal keeps the segment's id (`segmentId`), so renaming the segment changes nothing.
 */
export default function SegmentSelect({ id = 'deals-field-segment', value, onChange }) {
  const [segments] = useCollection('segments');
  // Labels for the list; two segments with one name get a number so both can be picked.
  const options = useMemo(() => {
    const seen = new Map();
    return segments
      .filter(s => String(s?.name ?? '').trim())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => {
        const n = (seen.get(s.name) || 0) + 1;
        seen.set(s.name, n);
        return { id: s.id, label: n > 1 ? `${s.name} (${n})` : s.name };
      });
  }, [segments]);

  const current = options.find(o => o.id === value);
  const labels = ['', ...(value && !current ? ['Segment not available to you'] : []), ...options.map(o => o.label)];
  const picked = current ? current.label : value ? 'Segment not available to you' : '';

  return (
    <div>
      <label htmlFor={id} className="form-label">Segment</label>
      <SelectDropdown id={id}
        value={picked}
        onChange={(label) => {
          if (label === 'Segment not available to you') return;
          onChange(options.find(o => o.label === label)?.id || '');
        }}
        options={labels}
        emptyLabel="No segment"
      />
      <p className="text-2xs text-gray-500 mt-1">
        {options.length ? 'The deal shows in this segment on the Customer Segments page.' : 'No segments yet. Create one on the Customer Segments page.'}
      </p>
    </div>
  );
}
