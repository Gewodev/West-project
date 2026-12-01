import { useLayoutEffect, type RefObject } from 'react';

export function usePickerLayer(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const picker = ref.current;
    if (!open || !picker || typeof picker.showPopover !== 'function') return;
    picker.showPopover();
    return () => {
      if (picker.matches(':popover-open')) picker.hidePopover();
    };
  }, [ref, open]);
}
