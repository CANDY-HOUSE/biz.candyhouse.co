import { Box, CircularProgress } from '@mui/material';

const emptySx = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '20px',
  minHeight: '60vh',
  px: '20px',
  color: 'text.disabled',
  fontSize: 17,
  fontWeight: 600,
  textAlign: 'center',
};

// What a tab (devices, vision, contacts) shows in place of its list when there is nothing to list: no search box, only
// its own mark (a hint or an icon), centred and grey. While the list is still being read a spinner turns under the
// mark; its place is kept, so the mark does not move when it stops.
export default function ListEmpty({ loading = false, children }) {
  return (
    <Box sx={emptySx}>
      {children}
      <Box sx={{ height: 24 }}>{loading && <CircularProgress size={24} />}</Box>
    </Box>
  );
}
