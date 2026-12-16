import { useRef } from 'react';
import useFitHeight from '../../hooks/useFitHeight';
import { TABLE_BOX, FIT_SCREEN } from './tableBox';

// The scroll box every page table sits in (ui/tableBox.js): no taller than the
// room left on screen below its top (hooks/useFitHeight.js), so both its
// scrollbars are in view whenever the table is. className gives its max-height
// class (FIT_SCREEN unless a shorter cap is wanted) and any other classes.
export default function TableScroll({ className = FIT_SCREEN, children, ...rest }) {
  const ref = useRef(null);
  useFitHeight(ref);
  return (
    <div ref={ref} className={`${TABLE_BOX} ${className}`} {...rest}>
      {children}
    </div>
  );
}
