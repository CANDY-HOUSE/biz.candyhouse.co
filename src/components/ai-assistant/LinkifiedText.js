import { Fragment } from 'react';
import { Box } from '@mui/material';

/* 只认 http(s) 链接，不解析 Markdown：回复是纯文本。日文、中文全角标点紧跟在链接后面时不算进链接 */
const URL_RE = /https?:\/\/[^\s<>"'`　-〿！-／：-＠]+/g;
const TRAILING_RE = /[.,;:!?]+$/;

/* 句末的英文标点、没有配对的右括号不属于链接 */
const trimUrl = (url) => {
  let value = url.replace(TRAILING_RE, '');
  while (value.endsWith(')') && (value.match(/\(/g) || []).length < (value.match(/\)/g) || []).length) {
    value = value.slice(0, -1).replace(TRAILING_RE, '');
  }
  return value;
};

const splitLinks = (text) => {
  const source = String(text ?? '');
  const parts = [];
  let last = 0;
  for (const match of source.matchAll(URL_RE)) {
    const url = trimUrl(match[0]);
    if (match.index > last) parts.push({ text: source.slice(last, match.index) });
    parts.push({ url });
    last = match.index + url.length;
  }
  if (last < source.length) parts.push({ text: source.slice(last) });
  return parts;
};

/**
 * 纯文本，其中的网址可以点（新标签页打开）。
 * AI 气泡里链接用主色加粗突出；用户气泡底色就是主色，链接用气泡的白字加下划线区分。
 */
export default function LinkifiedText({ text, mine = false }) {
  return splitLinks(text).map((part, index) =>
    part.url ? (
      <Box
        key={index}
        component="a"
        href={part.url}
        target="_blank"
        rel="noopener noreferrer"
        sx={{
          color: mine ? 'inherit' : 'primary.main',
          fontWeight: 600,
          textDecoration: 'underline',
          textUnderlineOffset: '2px',
          wordBreak: 'break-all',
        }}
      >
        {part.url}
      </Box>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    )
  );
}
