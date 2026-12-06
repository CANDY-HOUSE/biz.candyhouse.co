import React, { useState, forwardRef, useImperativeHandle } from 'react';
import { Fab } from '@mui/material';
import { ModalSheet } from '@/components/Sheet';
import AddIcon from '@mui/icons-material/Add';

const SesameFloatingAdd = forwardRef(
  ({ children, popupComponent, isMobile = false, onClose, fabSx, maxWidth = 'md' }, ref) => {
    const [open, setOpen] = useState(false);
    const shouldShowButton = isMobile && popupComponent;

    const handleOpen = () => {
      setOpen(true);
    };

    const handleClose = () => {
      setOpen(false);
      onClose && onClose();
    };

    useImperativeHandle(
      ref,
      () => ({
        handleClose,
        handleOpen,
      }),
      [open]
    );

    return (
      <>
        {children}
        {shouldShowButton && (
          <Fab
            onClick={handleOpen}
            sx={{
              position: 'fixed',
              bottom: 16,
              right: 16,
              zIndex: 1000,
              bgcolor: 'rgba(255,255,255,0.3)',
              '&:hover': {
                bgcolor: 'rgba(255,255,255,0.5)',
              },
              boxShadow: '0 6px 20px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.08)',
              ...fabSx,
            }}
          >
            <AddIcon color="primary" />
          </Fab>
        )}
        {popupComponent && (
          <ModalSheet open={open} maxWidth={maxWidth} onClose={handleClose}>
            {popupComponent}
          </ModalSheet>
        )}
      </>
    );
  }
);

export default SesameFloatingAdd;
