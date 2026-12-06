import { createTheme } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import RadioButtonUncheckedRounded from '@mui/icons-material/RadioButtonUncheckedRounded';
import RemoveCircleRounded from '@mui/icons-material/RemoveCircleRounded';
import baseTheme from '@/theme/theme';
import { hairline, hoverSx, ios, pullDownMenuSx } from '@/theme/appHomeStyle';
import { emptyNoteSx, groupLabelSx } from '@/components/SettingsGroup';

// The one look of every data table (DataTable): an iOS grouped list drawn with a table.
// The table is one rounded card on the grouped background, like every settings group and the one-time passcode
// panel: column titles are small grey captions in its first row, rows are separated by hairlines, selection is
// the round check mark. Only the skin lives here: what a table shows and does stays with it.

// The title of a table, of a detail page and of a panel.
export const tableTitleSx = { fontSize: 20, fontWeight: 600, color: ios.label };

// The grouped background a table sits on (its title, search box and toolbar are on it too), so the card reads
// as a card on white pages and inside white panels alike.
// Sideways the parts inset themselves (tableInsetSx), so a settings group placed under the table lines up with it.
export const tableGroundSx = { m: '16px', py: '16px', bgcolor: ios.background, borderRadius: ios.cardRadius };
export const tableInsetSx = { mx: '16px' };
// A table that is the whole page (a list page: users, groups, cards) has no panel of its own: it sits on the page's
// grouped background like a card list, so its first row (search box, add button) is where a card list has it.
export const wholePageGroundSx = { m: 0, pt: '3px', borderRadius: 0, bgcolor: 'transparent' };

// Small grey lines around the card: the caption above it and the note below ("2 件"), the same as on a settings group.
export const tableCaptionSx = { ...groupLabelSx, pt: '4px', pb: '6px' };
export const tableNoteSx = { ...groupLabelSx, pt: '8px' };

// What is selected, next to the toolbar ("2 件選択中").
export const toolbarNoteSx = { ml: '4px', fontSize: 13, color: ios.secondaryLabel, whiteSpace: 'nowrap' };

// "選択" / "完了" at the end of the toolbar row: a plain tinted text button, as in an iOS navigation bar.
export const textToolSx = {
  minWidth: 0,
  minHeight: 32,
  px: '6px',
  fontSize: 15,
  fontWeight: 400,
  color: ios.tint,
  whiteSpace: 'nowrap',
  '&:hover': { bgcolor: 'transparent' },
};

// The delete action once something is selected.
export const dangerToolSx = { color: ios.red };

// An id or number in a cell (card id, passcode): fixed-width digits.
export const codeCellSx = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 12.5,
  letterSpacing: 0,
};

// A cell with nothing to show ("未設定").
export const emptyCellSx = { color: ios.tertiaryLabel };

// The row of toolbar actions.
export const toolbarSx = { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px' };

// A secondary action as a tinted capsule ("一括登録・更新", "登録").
export const capsuleButtonSx = {
  minHeight: 34,
  px: '14px',
  border: 'none',
  borderRadius: '17px',
  bgcolor: ios.tintFill,
  color: ios.tint,
  fontSize: 15,
  fontWeight: 600,
  boxShadow: 'none',
  '&:hover': { border: 'none', bgcolor: ios.tintFill, boxShadow: 'none' },
  '&.Mui-disabled': { border: 'none', bgcolor: ios.fill, color: ios.tertiaryLabel },
};

const captionSx = { fontSize: 13, fontWeight: 400, color: ios.secondaryLabel };
// Below this width the library stacks each row into "column title / value" pairs.
export const narrow = '@media (max-width: 899.95px)';
const emptyTitle = '[class*="MUIDataTableBody-emptyTitle"]';
// the first data cell of a row: right after the selection cell, or first when rows are not selectable
const dataCell = 'td[class*="MUIDataTableBodyCell"]';
const nameCells = [`td[class*="MUIDataTableSelectCell"] + td`, `${dataCell}:first-of-type`];
const nameCell = nameCells.join(', ');

const skin = {
  MuiCircularProgress: baseTheme.components.MuiCircularProgress,
  MuiTypography: { styleOverrides: { root: { letterSpacing: '0.02rem' } } },
  MuiCheckbox: {
    defaultProps: {
      disableRipple: true,
      icon: <RadioButtonUncheckedRounded />,
      checkedIcon: <CheckCircleRounded />,
      indeterminateIcon: <RemoveCircleRounded />,
    },
    styleOverrides: {
      root: {
        padding: 8,
        color: ios.tertiaryLabel,
        '& .MuiSvgIcon-root': { fontSize: 22 },
        '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: ios.tint },
        '&.Mui-disabled': { color: ios.fill },
      },
    },
  },
  MUIDataTable: {
    styleOverrides: {
      paper: { backgroundColor: 'transparent', backgroundImage: 'none' },
      // the card: column titles and rows
      responsiveBase: { backgroundColor: ios.card, borderRadius: ios.cardRadius },
      // No rows (not read yet, none, no match): the card holds that one line alone, without column titles over nothing.
      // narrow: records are blocks (see MUIDataTableBodyRow), so the table is one too
      tableRoot: {
        [`&:has(${emptyTitle}) > thead`]: { display: 'none' },
        [narrow]: { display: 'block', '& > tbody': { display: 'block' } },
      },
    },
  },
  MuiTableCell: {
    styleOverrides: {
      root: {
        padding: '0 10px',
        borderBottom: hairline,
        fontSize: 15,
        color: ios.secondaryLabel,
        '&:first-of-type': { paddingLeft: 16 },
        '&:last-of-type': { paddingRight: 16 },
      },
      head: { ...captionSx, backgroundColor: 'transparent', whiteSpace: 'nowrap' },
      footer: { borderBottom: 'none' },
    },
  },
  MUIDataTableHeadCell: {
    styleOverrides: {
      fixedHeader: { backgroundColor: 'transparent' },
      data: captionSx,
      sortActive: { color: ios.label },
      toolButton: { ...captionSx, margin: 0, padding: '2px 0', minWidth: 0, textTransform: 'none' },
    },
  },
  MUIDataTableSelectCell: {
    styleOverrides: { headerCell: { backgroundColor: 'transparent' }, fixedLeft: { backgroundColor: 'transparent' } },
  },
  MUIDataTableBodyRow: {
    styleOverrides: {
      // the hairline between two records
      responsiveStacked: {
        [narrow]: { border: 'none', borderBottom: hairline, '&:last-of-type': { borderBottom: 'none' } },
      },
      root: {
        // the first column names the row; the others step back to grey
        [`& > ${nameCell}`]: { color: ios.label, fontWeight: 500 },
        '&:last-of-type > td': { borderBottom: 'none' },
        [narrow]: {
          // a record is one block of the list: its name as the title, then one "column title … value" line per
          // column, the value at the right end and cut with an ellipsis when it does not fit. The record is a block as
          // wide as the card, so nothing in it can widen the card (never scrolled sideways)
          display: 'block',
          padding: '10px 0',
          [`& > ${dataCell}`]: {
            display: 'flex',
            alignItems: 'baseline',
            gap: '12px',
            width: '100%',
            boxSizing: 'border-box',
            padding: '0 16px',
            borderBottom: 'none',
          },
          [`& > ${dataCell} > div`]: { flexShrink: 0, width: 'auto', padding: '3px 0' },
          [`& > ${dataCell} > div:first-of-type`]: captionSx,
          [`& > ${dataCell} > div:last-of-type`]: {
            flex: '1 1 0',
            minWidth: 0,
            overflow: 'hidden',
            textAlign: 'right',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
          // a value made of parts (chips) wraps onto more lines instead, and a chip longer than the line wraps its own
          // text; a column with nothing in it has no line
          [`& > ${dataCell} > div:last-of-type:has(> *)`]: {
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: '4px',
            whiteSpace: 'normal',
            '& .MuiChip-root': { height: 'auto', minHeight: 32, maxWidth: '100%' },
            '& .MuiChip-label': { paddingBlock: '4px', whiteSpace: 'normal', overflowWrap: 'anywhere' },
          },
          [`& > ${dataCell}:has(> div:last-of-type:empty)`]: { display: 'none' },
          [`& > ${nameCells.map((cell) => `${cell} > div:first-of-type`).join(', & > ')}`]: { display: 'none' },
          [`& > ${nameCells.map((cell) => `${cell} > div:last-of-type`).join(', & > ')}`]: {
            paddingBottom: 4,
            fontSize: 17,
            justifyContent: 'flex-start',
            textAlign: 'left',
          },
          // the "no results" row is one line across the card, not a title / value pair (the cell holds both halves)
          [`&:has(${emptyTitle}) > td`]: { display: 'block', width: '100%', height: 'auto', maxHeight: 'none' },
          [`&:has(${emptyTitle}) > td > div`]: { display: 'none' },
          [`&:has(${emptyTitle}) > td > div:last-of-type`]: { display: 'block', width: '100%' },
        },
        ...hoverSx({ backgroundColor: ios.pressed }),
        '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: ios.tintFill },
      },
    },
  },
  // Narrow screens: the library stacks a row into "column title / value" pairs. One hairline between records, none inside.
  MUIDataTableBodyCell: {
    styleOverrides: {
      stackedCommon: {
        [narrow]: {
          borderBottom: 'none',
          fontSize: 15,
          verticalAlign: 'top',
          maxHeight: 'none',
        },
      },
    },
  },
  MUIDataTableBody: {
    styleOverrides: { emptyTitle: emptyNoteSx },
  },
  MuiTablePagination: {
    styleOverrides: {
      root: { color: ios.secondaryLabel, borderBottom: 'none', overflow: 'visible' },
      toolbar: { minHeight: '36px !important', padding: '0 !important' },
      selectLabel: { ...captionSx, margin: 0 },
      displayedRows: { ...captionSx, margin: 0, fontVariantNumeric: 'tabular-nums' },
      select: { fontSize: 13, color: ios.label },
      actions: {
        marginLeft: 8,
        '& .MuiIconButton-root': { padding: 4, color: ios.label },
        '& .MuiIconButton-root.Mui-disabled': { color: ios.tertiaryLabel },
      },
    },
  },
  // The one small pop-up left in a table (the pager's rows-per-page choice) is the project's pull-down menu.
  // Actions (delete, export) open the bottom ActionMenu instead.
  MuiMenu: { styleOverrides: { paper: pullDownMenuSx } },
  MuiListSubheader: {
    styleOverrides: { root: { ...captionSx, lineHeight: '30px', backgroundColor: 'transparent' } },
  },
  MuiDivider: { styleOverrides: { root: { margin: '0 !important', borderColor: ios.separator } } },
  MuiTooltip: {
    styleOverrides: {
      tooltip: { fontSize: 12, borderRadius: 8, backgroundColor: 'rgba(60,60,67,0.92)', color: '#fff' },
    },
  },
};

// Rows that open a detail page end with the disclosure chevron, as iOS list rows do. Added by a table whose rows
// can be clicked; on narrow screens (stacked rows) the whole record is the target and no chevron is drawn.
export const disclosureRows = {
  MuiTableCell: { styleOverrides: { root: { '&:last-of-type': { paddingRight: 32 } } } },
  MUIDataTableBodyRow: {
    styleOverrides: {
      root: {
        [`&:not(:has(${emptyTitle})) > td:last-of-type`]: {
          position: 'relative',
          '&::after': {
            content: '""',
            position: 'absolute',
            right: 15,
            top: '50%',
            width: 7,
            height: 7,
            borderTop: `2px solid ${ios.tertiaryLabel}`,
            borderRight: `2px solid ${ios.tertiaryLabel}`,
            transform: 'translateY(-50%) rotate(45deg)',
            [narrow]: { display: 'none' },
          },
        },
      },
    },
  },
};

// outerTheme: the page's theme (its palette follows the appearance); components: what one table adds on top of the skin.
export const tableTheme = (outerTheme, components = {}) =>
  createTheme({
    palette: {
      mode: outerTheme.palette.mode,
      background: outerTheme.palette.background,
      text: outerTheme.palette.text,
      divider: outerTheme.palette.divider,
      primary: { main: '#28aeb1' },
      info: outerTheme.palette.info,
      error: { light: '#db807c', main: '#CC4A44' },
    },
    typography: {
      fontFamily: "'Noto Sans JP', sans-serif",
      h2: { fontSize: '22px', fontWeight: 'bold' },
      h4: { fontSize: '16px' },
      h5: { fontSize: '14px' },
      button: { textTransform: 'none' },
    },
    components: deepmerge(skin, components),
  });
