import { SvgIcon } from '@mui/material';
import ChatBubbleRoundedIcon from '@mui/icons-material/ChatBubbleRounded';
import XIcon from '@mui/icons-material/X';

/* The places the same assistant can be talked to: this site, and the LINE / X accounts.
   One table for their marks, used by the conversation history and by the links on the welcome view.
   color is the mark's own brand color (a fixed color, the one exception to "theme colors only");
   without it the mark follows the text color, as the X mark must (black on light, white on dark). */

export const assistantGradient = 'linear-gradient(158deg, #57e1da, #21c5c1 46%, #08a3a9)';

export const AssistantIcon = (props) => (
  <SvgIcon viewBox="-18 -18 36 36" {...props}>
    <path d="M-16.1-1.15C-16.1-8.73-8.94-14.45 0-14.45S16.1-8.69 16.1-1.15C16.1 6.43 8.95 12.14 0 12.14c-1.56 0-3.23-.17-4.66-.52-2.63 1.94-6.29 3.36-9.45 3.29-.49.01-.72-.46-.33-.8 2.07-1.79 3.17-3.55 3.51-5.5C-14.12 6.19-16.1 2.72-16.1-1.15Z" />
  </SvgIcon>
);

const LineIcon = (props) => (
  <SvgIcon viewBox="0 0 24 24" {...props}>
    <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
  </SvgIcon>
);

const PLATFORMS = {
  BIZ: { Icon: AssistantIcon },
  LINE: { Icon: LineIcon, color: '#06C755' },
  X: { Icon: XIcon },
};

/** @returns {{ Icon: React.ElementType, color?: string }}  an unknown platform gets a plain chat bubble */
export const platformOf = (platform) => PLATFORMS[platform] ?? { Icon: ChatBubbleRoundedIcon };
