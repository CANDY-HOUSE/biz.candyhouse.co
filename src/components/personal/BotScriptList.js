import React, { useState } from 'react';
import { Box, Button, IconButton } from '@mui/material';
import { lockSettingsInteraction } from '../lockSettingsInteraction';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { VerticalSortable, useSortableRow, arrayMove } from '@/components/VerticalSortable';
import useOptimisticOrder from '@/hooks/useOptimisticOrder';
import { cardTrailingSlotSx } from './deviceCardLayout';

function ScriptRow({ script, onRun, disabled }) {
  const { setNodeRef, attributes, listeners, style } = useSortableRow(script.id, disabled);
  return (
    <Box ref={setNodeRef} style={style} sx={{ display: 'flex' }}>
      <Button
        disabled={disabled}
        onClick={() => onRun(script.id)}
        {...attributes}
        {...listeners}
        disableRipple
        sx={{
          flex: 1,
          justifyContent: 'flex-start',
          color: 'text.primary',
          touchAction: 'pan-y',
          fontSize: 17,
          '&.Mui-disabled': { color: 'text.primary' },
        }}
      >
        {script.name}
      </Button>
      <IconButton
        disabled={disabled}
        onClick={() => onRun(script.id)}
        disableRipple
        aria-label={script.name}
        sx={{
          ...cardTrailingSlotSx,
          color: 'primary.main',
          '&.Mui-disabled': { color: 'primary.main' },
        }}
      >
        <PlayArrowIcon />
      </IconButton>
    </Box>
  );
}

export default function BotScriptList({ scripts, onRun, onError, onReorder }) {
  const [busy, setBusy] = useState(false);
  const [orderedScripts, proposeOrder] = useOptimisticOrder(scripts, 'id');
  const run = async (id) => {
    if (busy) return;
    setBusy(true);
    try {
      await onRun(id);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  };
  const reorder = async (from, to) => {
    if (busy) return;
    const ids = arrayMove(orderedScripts, from, to).map((script) => script.id);
    // Keep the dropped order visible while the existing save request completes.
    const settle = proposeOrder(ids);
    setBusy(true);
    try {
      await onReorder(ids);
    } catch (error) {
      onError(error);
    } finally {
      settle();
      setBusy(false);
    }
  };
  return (
    <Box sx={lockSettingsInteraction}>
      <VerticalSortable ids={orderedScripts.map((script) => script.id)} keyboard onMove={reorder}>
        {orderedScripts.map((script) => (
          <ScriptRow key={script.id} script={script} onRun={run} disabled={busy} />
        ))}
      </VerticalSortable>
    </Box>
  );
}
