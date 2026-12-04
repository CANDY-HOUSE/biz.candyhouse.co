import React, { useState } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import ExportIcon from '@mui/icons-material/IosShareRounded';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { toolButtonSx } from '@/theme/appHomeStyle';

// The one export action: the round share button, then a bottom menu to pick what to export.
// options: [{ label, onSelect }]
export default function ExportMenu({ options, disabled = false }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  const stop = (event) => event.stopPropagation();

  return (
    <>
      <Tooltip title={t('csv.export.tooltip')}>
        <span>
          <IconButton
            sx={toolButtonSx}
            aria-label={t('csv.export.tooltip')}
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={disabled}
            onClick={(event) => {
              stop(event);
              setOpen(true);
            }}
            onMouseDown={stop}
            onMouseUp={stop}
          >
            <ExportIcon />
          </IconButton>
        </span>
      </Tooltip>
      <ActionMenu open={open} title={t('csv.export.tooltip')} onClose={() => setOpen(false)}>
        {options.map(({ label, onSelect }) => (
          <ActionMenuItem
            key={label}
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onSelect();
            }}
          >
            {label}
          </ActionMenuItem>
        ))}
      </ActionMenu>
    </>
  );
}
