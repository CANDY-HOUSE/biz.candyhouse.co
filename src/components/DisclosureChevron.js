import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { ios } from '@/theme/appHomeStyle';

/* 「点了在原地展开」的那个小箭头：收起时朝右（>），展开时转到朝下。全项目可展开的行都用它，
 * 和「点了进下一页」的 > 是同一个形状，只是它会转 */
export default function DisclosureChevron({ open, sx }) {
  return (
    <KeyboardArrowRightIcon
      sx={{
        flexShrink: 0,
        fontSize: 22,
        color: ios.tertiaryLabel,
        transform: open ? 'rotate(90deg)' : 'none',
        transition: `transform 0.25s ${ios.spring}`,
        ...sx,
      }}
    />
  );
}
