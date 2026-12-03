import EditRoundedIcon from '@mui/icons-material/EditRounded';

// The small tint-colored pencil shown right after a name that can be renamed by tapping it.
// One mark for the whole project (EditableText uses the same icon).
export default function EditMark({ sx }) {
  return (
    <EditRoundedIcon sx={{ ml: '4px', fontSize: '0.9em', color: 'primary.main', verticalAlign: '-0.1em', ...sx }} />
  );
}
