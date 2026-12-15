import { useLayoutEffect, useRef } from 'react';
import { Box, ButtonBase } from '@mui/material';
import { ios } from '@/theme/appHomeStyle';

const groupSx = (fill) => ({
  display: fill ? 'flex' : 'inline-flex',
  maxWidth: '100%',
  p: '2px',
  bgcolor: ios.fill,
  borderRadius: '9px',
});

const segmentSx = (selected, fill) => ({
  /* 放不下一行时各段一起收窄、段里的字折行，不撑出卡片 */
  flex: fill ? 1 : '0 1 auto',
  minWidth: 40,
  minHeight: 32,
  px: '10px',
  py: '4px',
  borderRadius: '7px',
  fontSize: 14,
  lineHeight: '18px',
  fontWeight: selected ? 600 : 500,
  color: ios.label,
  bgcolor: selected ? ios.segment : 'transparent',
  boxShadow: selected ? '0 3px 8px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)' : 'none',
  transition: 'background-color 0.2s ease, box-shadow 0.2s ease',
});

const LARGE_FONT_SIZE = 22;

/* large 的尺寸都按字号算（em）：一行放不下时只改字号，留白和圆角跟着一起缩 */
const largeGroupSx = {
  p: '0.14em',
  borderRadius: '0.64em',
  fontSize: LARGE_FONT_SIZE,
  overflow: 'hidden',
};

const largeSegmentSx = (selected) => ({
  flexShrink: 0,
  minHeight: '2em',
  px: '0.8em',
  borderRadius: '0.5em',
  fontSize: '1em',
  lineHeight: 1.3,
  fontWeight: selected ? 700 : 600,
  whiteSpace: 'nowrap',
});

/* large：一行放不下（手机上的日语）就把字号缩到刚好放下，不折行、不截断 */
const useFitOneLine = (large, labels) => {
  const groupRef = useRef(null);
  useLayoutEffect(() => {
    if (!large) return undefined;
    const group = groupRef.current;
    const fit = () => {
      group.style.fontSize = `${LARGE_FONT_SIZE}px`;
      const ratio = Math.min(1, group.clientWidth / group.scrollWidth);
      group.style.fontSize = `${Math.floor(LARGE_FONT_SIZE * ratio * 10) / 10}px`;
    };
    fit();
    let frame;
    /* 改字号会改变父元素的高度：放到下一帧再量，免得在回调里改布局触发 ResizeObserver 的循环报错 */
    const observer = new ResizeObserver(() => {
      frame = requestAnimationFrame(fit);
    });
    observer.observe(group.parentElement);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [large, labels]);
  return groupRef;
};

/* iOS 的分段选择：几项里选一项，选中的那段浮起。全项目只有这一个，不用 Radio / ToggleButtonGroup 另画。
 * options: [{ value, label }]，label 可以是图标（这时给 ariaLabel）；fill：各段平分整行（页签），不给时按内容宽
 * large：页面级的切换（扩展功能的品类），字和段都放大，label 只能是文字 */
export default function Segmented({ value, options, onChange, fill = false, large = false, sx }) {
  const groupRef = useFitOneLine(large, large && options.map((option) => option.label).join());
  return (
    <Box ref={groupRef} role="radiogroup" sx={{ ...groupSx(fill), ...(large && largeGroupSx), ...sx }}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <ButtonBase
            key={option.value}
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            onClick={() => selected || onChange(option.value)}
            sx={{ ...segmentSx(selected, fill), ...(large && largeSegmentSx(selected)) }}
          >
            {option.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
