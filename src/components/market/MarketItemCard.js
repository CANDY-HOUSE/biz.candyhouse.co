import { Box, ButtonBase, Typography } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { ios } from '@/theme/appHomeStyle';

export const gridSx = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
  gap: '12px',
};

const tagSx = {
  position: 'absolute',
  top: 6,
  left: 6,
  maxWidth: 'calc(100% - 12px)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  px: 0.75,
  borderRadius: 1,
  bgcolor: 'rgba(0,0,0,0.55)',
  color: '#fff',
  fontSize: 11,
  lineHeight: '18px',
};

export default function MarketItemCard({ poster, name, tag, subtitle, highlight, onClick }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{ display: 'block', textAlign: 'left', borderRadius: '14px', overflow: 'hidden', bgcolor: ios.card }}
    >
      <Box sx={{ position: 'relative', aspectRatio: '4 / 3', bgcolor: '#2A2A2E' }}>
        {poster ? (
          <Box
            component="img"
            src={poster}
            alt=""
            loading="lazy"
            sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'rgba(255,255,255,0.85)',
            }}
          >
            <PlayArrowIcon />
          </Box>
        )}
        {tag && <Box sx={tagSx}>{tag}</Box>}
      </Box>
      <Box sx={{ px: 1.25, py: 1 }}>
        <Typography noWrap sx={{ fontSize: 14, fontWeight: 500, color: ios.label }}>
          {name}
        </Typography>
        <Typography noWrap sx={{ fontSize: 12, color: highlight ? ios.tint : ios.secondaryLabel }}>
          {subtitle}
        </Typography>
      </Box>
    </ButtonBase>
  );
}
