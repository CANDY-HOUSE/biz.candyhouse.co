import { createContext, forwardRef, useContext, useEffect, useRef, useState } from 'react';
import {
  Box,
  ButtonBase,
  CircularProgress,
  Dialog,
  IconButton,
  InputBase,
  Slide,
  Typography,
  useMediaQuery,
} from '@mui/material';
import RemoveCircle from '@mui/icons-material/RemoveCircle';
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

/* 手机上的整页面板：从底部升起，盖满整屏、没有圆角和边线（上面留一条缝只会露出一截暗色的遮罩） */
const SlideUp = forwardRef((props, ref) => <Slide ref={ref} direction="up" {...props} />);
const pagePaperSx = {
  m: 0,
  width: '100%',
  maxWidth: '100%',
  height: '100dvh',
  maxHeight: 'none',
  borderRadius: 0,
  border: 'none',
};

/* 弹窗里的卡片：一行或多行，行与行之间一条细线 */
export const sheetCardSx = {
  ...groupCardSx,
  /* 内容比弹窗高时由弹窗滚动；不加这句卡片会被压扁，下半截被裁掉 */
  flexShrink: 0,
  '& > :not(:last-child)': { borderBottom: hairline },
};

const shakeFrames = [0, -10, 10, -8, 8, -4, 4, 0].map((x) => `translateX(${x}px)`);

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
 * page：内容比手机一屏长（选设备、选成员的清单，付款表单）。手机上是从底部升起、盖满整屏的面板，宽屏仍是居中的卡片。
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
  page = false,
  shake = 0,
  onClose,
  onConfirm,
  children,
}) {
  const { t } = useTranslation();
  const asPage = useMediaQuery((theme) => theme.breakpoints.down('sm')) && page;
  const paper = useRef(null);
  /* shake 每变一次，整个弹窗左右抖一下：确认被拒（如必填项还空着）时用 */
  useEffect(() => {
    if (shake) paper.current?.animate({ transform: shakeFrames }, 400);
  }, [shake]);
  return (
    <Dialog
      open={open}
      onClose={() => dismissable && !busy && onClose()}
      fullWidth
      maxWidth={typeof maxWidth === 'number' ? false : maxWidth}
      {...(asPage && { TransitionComponent: SlideUp })}
      PaperProps={{
        ref: paper,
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
          ...(asPage && pagePaperSx),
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
          pb: asPage ? 'max(20px, env(safe-area-inset-bottom))' : '20px',
          overflowY: 'auto',
          ...(asPage && { flex: 1 }),
        }}
      >
        {children}
      </Box>
    </Dialog>
  );
}

const ModalBarContext = createContext(null);

/* 弹窗的标题只有一个出处：弹窗里的内容自己说（它知道自己是什么），外壳和页面都不另给。
 * 内容用它把标题和「确定」放到弹窗顶栏（左「取消」、右「确定」，和 Sheet 一样），不在内容里另画按钮；
 * 只是给人看或让人选一项的内容不传 onConfirm，顶栏只有标题和「关闭」。
 * bar: { title, confirmLabel, canConfirm, busy, page, onConfirm }（page 见 Sheet）
 * 返回内容是否在弹窗里：不在（内容自己就是一页）时没有顶栏，由内容自己画那个操作 */
export function useModalBar({ title, confirmLabel, canConfirm = true, busy = false, page = false, onConfirm }) {
  const setBar = useContext(ModalBarContext);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;
  const confirms = Boolean(onConfirm);
  useEffect(() => {
    setBar?.({
      title,
      confirmLabel,
      canConfirm,
      busy,
      page,
      onConfirm: confirms ? () => confirm.current() : undefined,
    });
  }, [setBar, title, confirmLabel, canConfirm, busy, page, confirms]);
  useEffect(() => () => setBar?.(null), [setBar]);
  return Boolean(setBar);
}

/* 顶栏交给内容的 Sheet：标题和按钮由内容用 useModalBar 给；内容没给时（一组分了小标题的操作）顶栏只有「关闭」 */
export function ModalSheet({ children, ...sheet }) {
  const [bar, setBar] = useState(null);
  return (
    <Sheet
      {...sheet}
      {...(bar && {
        title: bar.title,
        busy: bar.busy,
        page: bar.page,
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

/* 卡片里的一行可以点的操作（主题色文字，居中）：弹窗里 sheetCardSx 的卡片、页面上 SettingsGroup 的卡片都用它。
 * danger：删除这类不能撤回的事，文字用红色 */
export function SheetAction({ children, danger, ...props }) {
  return (
    <ButtonBase
      {...props}
      sx={{
        width: '100%',
        minHeight: 52,
        px: '16px',
        fontSize: 17,
        color: danger ? ios.red : 'primary.main',
        '&:active': { bgcolor: ios.pressed },
        '&.Mui-disabled': { opacity: 0.4 },
      }}
    >
      {children}
    </ButtonBase>
  );
}

/* 卡片里的一行输入框。onEnter：按回车时做的事（输入法选字时的回车不算）。
 * multiline：多行的文本框（行数用 minRows / maxRows），回车换行，不触发 onEnter */
export function SheetField({ label, value, onChange, onEnter, maxLength, inputProps, multiline, ...props }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 52, px: '16px', ...(multiline && { py: '14px' }) }}>
      <InputBase
        fullWidth
        multiline={multiline}
        value={value}
        inputProps={{ maxLength, 'aria-label': label, ...inputProps }}
        onChange={(e) => onChange(maxLength ? e.target.value.slice(0, maxLength) : e.target.value)}
        onKeyDown={(e) => !multiline && e.key === 'Enter' && !e.nativeEvent.isComposing && onEnter?.()}
        /* 不小于 16px：再小，iOS 在光标落进去时会把整页放大 */
        sx={{ fontSize: 17, color: ios.label, '& input, & textarea': { p: 0 } }}
        {...props}
      />
    </Box>
  );
}

/* 卡片上面的一行灰色小字：这张卡片是什么 */
export function SheetLabel({ children }) {
  return <Typography sx={{ ...groupLabelSx, pb: '6px' }}>{children}</Typography>;
}

/* 卡片下面的一行灰色小字：填写说明。弹窗里不写红字：没填对时右上角按不了（canConfirm），
 * 请求失败走提示条，见 services/operationFailure.js 的 notifyOperationFailure */
export function SheetNote({ children }) {
  if (!children) return null;
  return <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{children}</Typography>;
}

/* 一组「选进来的项」（群组里的设备、成员）：上面一行灰色小字，卡片里每项一行、右边的红色减号把它拿掉，
 * 最后一行是「选择…」（点了由页面打开选择列表 CheckTable）。
 * items: [{ id, name }]；canAdd 为 false 时（没有可选的了）最后一行按不了 */
export function SheetPicks({ header, items, onRemove, addLabel, canAdd = true, onAdd }) {
  const { t } = useTranslation();
  return (
    <Box>
      {header && <SheetLabel>{header}</SheetLabel>}
      <Box sx={sheetCardSx}>
        {items.map((item) => (
          <Box key={item.id} sx={{ display: 'flex', alignItems: 'center', minHeight: 52, pl: '16px', pr: '6px' }}>
            <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 17, color: ios.label }}>
              {item.name}
            </Typography>
            <IconButton aria-label={t('bizui.common.delete')} onClick={() => onRemove(item.id)}>
              <RemoveCircle sx={{ fontSize: 22, color: ios.red }} />
            </IconButton>
          </Box>
        ))}
        <SheetAction disabled={!canAdd} onClick={onAdd}>
          {addLabel}
        </SheetAction>
      </Box>
    </Box>
  );
}

/* 只填一行的彈窗：改名等。按 Enter 等於按右上角的按鈕：那個按鈕按不了時 Enter 也不動 */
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
          onEnter={() => sheet.canConfirm !== false && !sheet.busy && sheet.onConfirm()}
        />
      </Box>
    </Sheet>
  );
}
