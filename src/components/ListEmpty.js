import { Box } from '@mui/material';
import { AddButton } from '@/components/biz/device/DataSearch';
import { listSearchSx } from '@/services/appNavigation';
import { PageLoading } from './deferredComponent';

const emptySx = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: '60vh',
  px: '20px',
  color: 'text.disabled',
  fontSize: 17,
  fontWeight: 600,
  textAlign: 'center',
};

// What a tab (devices, vision, contacts) shows in place of its list when there is nothing to list: no search box, only
// the page spinner while the list is still being read, then the tab's own mark (a hint or an icon), centred and grey.
// The mark says "there is none", so it waits until that is known.
// onAdd: the add button stays where the list has it (the right end of the first row).
export default function ListEmpty({ loading = false, onAdd, children }) {
  if (loading) return <PageLoading />;
  return (
    <>
      {onAdd && (
        <Box sx={{ ...listSearchSx, display: 'flex', justifyContent: 'flex-end' }}>
          <AddButton onClick={onAdd} />
        </Box>
      )}
      <Box sx={emptySx}>{children}</Box>
    </>
  );
}
