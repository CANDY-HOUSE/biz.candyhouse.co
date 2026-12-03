import { SvgIcon } from '@mui/material';

/* 细线图标的画布：24×24、1.5 线宽、圆头圆角（系统图标的画法）。children 是 path / rect / circle */
export default function LineIcon({ children, ...props }) {
  return (
    <SvgIcon viewBox="0 0 24 24" {...props}>
      <g fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </SvgIcon>
  );
}
