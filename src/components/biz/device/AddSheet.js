import React, { useState, forwardRef, useImperativeHandle } from 'react';
import { ModalSheet } from '@/components/Sheet';

// A list page with the sheet its add button opens. The button itself is the list's (the right end of its first row,
// see DataSearch); it opens the sheet through ref.handleOpen, and the sheet's content closes it with ref.handleClose and names it
// (useModalBar).
const AddSheet = forwardRef(({ children, popupComponent, onClose, maxWidth = 'xs' }, ref) => {
  const [open, setOpen] = useState(false);
  const handleOpen = () => setOpen(true);
  const handleClose = () => {
    setOpen(false);
    onClose && onClose();
  };
  useImperativeHandle(ref, () => ({ handleClose, handleOpen }), [open]);

  return (
    <>
      {children}
      {popupComponent && (
        <ModalSheet open={open} maxWidth={maxWidth} onClose={handleClose}>
          {popupComponent}
        </ModalSheet>
      )}
    </>
  );
});

export default AddSheet;
