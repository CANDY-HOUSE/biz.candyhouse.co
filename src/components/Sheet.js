import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Dialog, InputBase, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { hairline, ios } from '@/theme/appHomeStyle';
import { groupCardSx, groupLabelSx } from '@/components/SettingsGroup';

/* 最上面一行的文字按钮：主题色文字，按下变淡 */
const actionSx = {
  minWidth: 0,
  minHeight: 36,
  px: '8px',
  borderRadius: '8px',
  fontSize: 17,
  color: 'primary.main',
  whiteSpace: 'nowrap',
  '&:active': { opacity: 0.4 },
  '&.Mui-disabled': { opacity: 0.4 },
};

/* 弹窗里的卡片：一行或多行，行与行之间一条细线 */
export const sheetCardSx = {
  ...groupCardSx,
  /* 内容比弹窗高时由弹窗滚动；不加这句卡片会被压扁，下半截被裁掉 */
  flexShrink: 0,
  '& > :not(:last-child)': { borderBottom: hairline },
};

/* 全项目唯一的弹窗外壳：最上面一行左边取消、正中标题、右边主要操作（加粗），下面放内容。
 * 各页面直接用它；全局弹窗（setModalContent，见 biz/CustomModal）的外壳也是它。
 * 要人确认时：有话要说明（删了不能恢复、会发生什么）用它；没有要说明的、只是「做 / 不做」用底部菜单 ActionMenu。
 * 不走它的：底部操作菜单（ActionMenu，如「改名 / 删除」）、从底部滑出的整块内容面板（Drawer），和没有标题按钮的进度遮罩。
 * 填东西 / 要人确认：传 onConfirm，右边是「保存」，confirmLabel 可换成要做的事（「确认」「继续」「打开设置」）；
 *   canConfirm 为 false 时按不了。只填一行用下面的 NameSheet；页面上「文字 + 小铅笔、点了改」用 EditableText
 *   （它弹的也是 NameSheet）；说明文字用 SheetText。
 * 只是给人看或让人选一项（二维码、几个选项）：不传 onConfirm，只有右边一个「关闭」；选项用 SheetAction。
 * danger：右边的操作是删除、重启这类不能撤回的事，文字用红色。
 * maxWidth：内容需要更宽时用，MUI 的断点名（默认 xs）或像素数。
 * dismissable 为 false：点旁边的空白处不关；没有 onConfirm 时连「关闭」也没有，由内容自己收尾 */
export function Sheet({
  open,
  title,
  busy,
  canConfirm = true,
  confirmLabel,
  danger = false,
  maxWidth = 'xs',
  dismissable = true,
  onClose,
  onConfirm,
  children,
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={() => dismissable && !busy && onClose()}
      fullWidth
      maxWidth={typeof maxWidth === 'number' ? false : maxWidth}
      PaperProps={{
        sx: {
          m: '16px',
          width: 'calc(100% - 32px)',
          ...(typeof maxWidth === 'number' && { maxWidth }),
          maxHeight: 'calc(100dvh - 32px)',
          borderRadius: ios.cardRadius,
          bgcolor: ios.background,
          backgroundImage: 'none',
          /* 深色外观下底色与遮罩都是黑的，描一圈细线才看得出弹窗的边 */
          border: hairline,
        },
      }}
    >
      {/* 两边的按钮至少放得下自己的字、有余地时一样宽（标题就在正中）；标题太长就在中间折行，不压到按钮 */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr)',
          alignItems: 'center',
          px: '8px',
          pt: '10px',
        }}
      >
        {onConfirm ? (
          <ButtonBase disabled={busy} onClick={onClose} sx={{ ...actionSx, justifySelf: 'start' }}>
            {t('bizui.common.cancel')}
          </ButtonBase>
        ) : (
          <span />
        )}
        <Typography
          sx={{
            px: 1,
            fontSize: 17,
            fontWeight: 600,
            color: ios.label,
            textAlign: 'center',
            overflowWrap: 'anywhere',
            textWrap: 'balance',
          }}
        >
          {title}
        </Typography>
        {onConfirm || dismissable ? (
          <ButtonBase
            disabled={busy || (!!onConfirm && !canConfirm)}
            onClick={onConfirm || onClose}
            sx={{ ...actionSx, justifySelf: 'end', fontWeight: 600, ...(danger && { color: ios.red }) }}
          >
            {busy ? (
              <CircularProgress size={18} color="inherit" />
            ) : onConfirm ? (
              confirmLabel || t('bizui.common.save')
            ) : (
              t('bizui.common.close')
            )}
          </ButtonBase>
        ) : (
          <span />
        )}
      </Box>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          px: '16px',
          pt: '16px',
          pb: '20px',
          overflowY: 'auto',
        }}
      >
        {children}
      </Box>
    </Dialog>
  );
}

const ModalBarContext = createContext(null);

/* 弹窗内容把自己的标题和「确定」放到弹窗顶栏（左「取消」、右「确定」，和 Sheet 一样），不在内容里另画按钮。
 * bar: { title, confirmLabel, canConfirm, busy, onConfirm }
 * 返回内容是否在弹窗里：不在（内容自己就是一页）时没有顶栏，由内容自己画那个操作 */
export function useModalBar({ title, confirmLabel, canConfirm = true, busy = false, onConfirm }) {
  const setBar = useContext(ModalBarContext);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;
  useEffect(() => {
    setBar?.({ title, confirmLabel, canConfirm, busy, onConfirm: () => confirm.current() });
  }, [setBar, title, confirmLabel, canConfirm, busy]);
  useEffect(() => () => setBar?.(null), [setBar]);
  return Boolean(setBar);
}

/* 顶栏可以交给内容的 Sheet：内容用 useModalBar 时按钮在顶栏，否则顶栏只有「关闭」 */
export function ModalSheet({ title, children, ...sheet }) {
  const [bar, setBar] = useState(null);
  return (
    <Sheet
      title={bar?.title || title}
      {...sheet}
      {...(bar && {
        busy: bar.busy,
        canConfirm: bar.canConfirm,
        confirmLabel: bar.confirmLabel,
        onConfirm: bar.onConfirm,
      })}
    >
      <ModalBarContext.Provider value={setBar}>{children}</ModalBarContext.Provider>
    </Sheet>
  );
}

/* 一段说明文字 */
export function SheetText({ children }) {
  return (
    <Typography sx={{ px: '4px', fontSize: 15, lineHeight: '20px', color: ios.label, whiteSpace: 'pre-line' }}>
      {children}
    </Typography>
  );
}

/* 卡片里的一行可以点的操作（主题色文字，居中），放在 sheetCardSx 的卡片里 */
export function SheetAction({ children, ...props }) {
  return (
    <ButtonBase
      {...props}
      sx={{
        width: '100%',
        minHeight: 52,
        px: '16px',
        fontSize: 17,
        color: 'primary.main',
        '&:active': { bgcolor: ios.pressed },
        '&.Mui-disabled': { opacity: 0.4 },
      }}
    >
      {children}
    </ButtonBase>
  );
}

/* 卡片里的一行输入框。onEnter：按回车时做的事（输入法选字时的回车不算） */
export function SheetField({ label, value, onChange, onEnter, maxLength, inputProps, ...props }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 52, px: '16px' }}>
      <InputBase
        fullWidth
        value={value}
        inputProps={{ maxLength, 'aria-label': label, ...inputProps }}
        onChange={(e) => onChange(maxLength ? e.target.value.slice(0, maxLength) : e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && onEnter?.()}
        /* 不小于 16px：再小，iOS 在光标落进去时会把整页放大 */
        sx={{ fontSize: 17, color: ios.label, '& input': { p: 0 } }}
        {...props}
      />
    </Box>
  );
}

/* 卡片下面的一行灰色小字：填写说明。弹窗里不写红字：没填对时右上角按不了（canConfirm），
 * 请求失败走提示条，见 services/operationFailure.js 的 notifyOperationFailure */
export function SheetNote({ children }) {
  if (!children) return null;
  return <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{children}</Typography>;
}

/* 只填一行的弹窗：改名等 */
export function NameSheet({ value, onChange, placeholder, ...sheet }) {
  return (
    <Sheet {...sheet}>
      <Box sx={sheetCardSx}>
        <SheetField
          autoFocus
          label={sheet.title}
          value={value}
          disabled={sheet.busy}
          placeholder={placeholder}
          onChange={onChange}
          onEnter={sheet.onConfirm}
        />
      </Box>
    </Sheet>
  );
}
