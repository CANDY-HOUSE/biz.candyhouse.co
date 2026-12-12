import BackButton from '@/components/BackButton';
import { ThemeProvider, useTheme } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import MUIDataTable from 'mui-datatables';
import LinkIcon from '@mui/icons-material/LinkRounded';
import DeleteIcon from '@mui/icons-material/DeleteOutlineRounded';
import React, { useEffect, useMemo, useState } from 'react';
import { gUtils } from '@/utils/gUtils';
import KeyIcon from '@mui/icons-material/VpnKeyOutlined';
import RefreshIcon from '@mui/icons-material/RefreshRounded';
import { AddButton, DataSearch } from './DataSearch';
import ListEmpty from '@/components/ListEmpty';
import TablePagination from '@mui/material/TablePagination';
import { Box, Button, CircularProgress, Stack, IconButton, Tooltip, Typography } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { Sheet, SheetText } from '@/components/Sheet';
import CredentialExportMenu from './CredentialExportMenu';
import ExportMenu from '@/components/ExportMenu';
import { useTranslation } from 'react-i18next';
import {
  dangerToolSx,
  disclosureRows,
  narrow,
  tableCaptionSx,
  tableGroundSx,
  wholePageGroundSx,
  tableInsetSx,
  tableNoteSx,
  tableTheme,
  tableTitleSx,
  textToolSx,
  toolbarNoteSx,
  toolbarSx,
} from './tableSkin';
import { toolButtonSx } from '@/theme/appHomeStyle';

// 同一个空数组：没给 data 时每次渲染都是它，依赖它的 effect 不会空转
const noRows = [];

// 一页列多少行
const rowsPerPage = 100;

export default function DataTable({
  data,
  text,
  columns,
  callRowClick,
  callAdd,
  callBind,
  callDelData,
  deleteNote,
  callSearch,
  searchPlaceholder,
  selectableRows = 'multiple',
  isKey = false,
  isDel = true,
  isCsv = true,
  onCsvClick = null,
  credentialExport = null,
  isBind = true,
  isBack = false,
  wholePage = false,
  onBack,
  isHideToolBar = false,
  btnCallKey,
  rowSelectable = undefined,
  ref = null,
  refreshTb = 0x23,
  callSelects,
  callRefresh,
  caption = null,
  below = null,
  loading = false,
  rowHeight = 'default',
}) {
  const { t } = useTranslation();
  const [deleteOpen, setDeleteOpen] = useState(false);
  // 多选：平时不显示勾选圈，行是干净的；点「選択」才出现勾选圈和删除，点「完了」收起并清掉已选的
  // 能多选、并且选了有事可做（删除、发钥匙、连携，或页面自己要用选中的行）才有「選択」
  const canSelect = selectableRows !== 'none' && Boolean(isDel || isKey || isBind || callSelects);
  const [selecting, setSelecting] = useState(false);
  // 正在搜索吗：没有行时，搜索中说「検索結果は０件です」，没在搜索说「まだありません」
  const [searching, setSearching] = useState(false);
  const [globalSelectedIndices, setGlobalSelectedIndices] = useState(new Set());
  const rows = data ?? noRows;
  // 行变少了（搜索、删除）就停在还有行的最后一页，不留在空页上
  const [wantedPage, setPage] = useState(0);
  const page = Math.min(wantedPage, Math.max(0, Math.ceil(rows.length / rowsPerPage) - 1));

  // 数据换了，原来选中的位置就不作数了
  useEffect(() => {
    setGlobalSelectedIndices(new Set());
  }, [data]);

  const getRowHeight = () => {
    const presetHeights = {
      small: 20,
      default: 52,
      large: 70,
    };
    if (typeof rowHeight === 'string' && rowHeight in presetHeights) {
      return presetHeights[rowHeight];
    }
    const numericHeight = Number(rowHeight);
    if (!isNaN(numericHeight) && numericHeight > 0) {
      return numericHeight;
    }
    return presetHeights.default;
  };

  const selectedRows = useMemo(
    () =>
      Array.from(globalSelectedIndices)
        .map((index) => rows[index])
        .filter(Boolean),
    [globalSelectedIndices, rows]
  );

  useEffect(() => {
    if (callSelects) callSelects(selectedRows);
  }, [selectedRows]);

  useEffect(() => {
    setDeleteOpen(false);
    setGlobalSelectedIndices(new Set());
    setPage(0);
  }, [refreshTb]);

  // 刪除選中的行：先確認一次。沒有要說明的用底部選單；刪了會連帶發生什麼（deleteNote）要說明時用 Sheet 的紅色確認。callDelData 返回 Promise 的（要等設備）：等的時候圈轉在垃圾桶上，不能再按
  const [deleting, setDeleting] = useState(false);
  const confirmDelete = () => {
    setDeleteOpen(false);
    if (deleting || selectedRows.length === 0 || !callDelData) return;
    const done = callDelData(selectedRows);
    if (!done?.finally) return;
    setDeleting(true);
    done.finally(() => setDeleting(false));
  };

  const outerTheme = useTheme();

  // 外观在 tableSkin.js；这里只加这张表自己的：工具栏可隐藏、行高可调
  const getMuiTheme = () =>
    tableTheme(
      outerTheme,
      deepmerge(callRowClick && !selecting ? disclosureRows : {}, {
        MUIDataTableToolbar: {
          styleOverrides: {
            root: {
              minHeight: 'auto',
              height: isHideToolBar ? '0px' : 'auto',
              display: isHideToolBar ? 'none' : 'block',
              padding: 0,
            },
          },
        },
        MuiTableCell: {
          styleOverrides: {
            root: {
              height: `${getRowHeight()}px`,
              maxHeight: `${getRowHeight()}px`,
              // 窄屏上一行摊开成几对「列名 / 值」，高度跟着内容走
              [narrow]: { height: 'auto', maxHeight: 'none' },
            },
          },
        },
        MUIDataTableBodyRow: {
          styleOverrides: {
            root: {
              height: `${getRowHeight()}px !important`,
              maxHeight: `${getRowHeight()}px !important`,
              overflow: 'hidden', // 防止内容溢出
              cursor: callRowClick || selecting ? 'pointer' : 'default',
              [narrow]: { height: 'auto !important', maxHeight: 'none !important' },
            },
          },
        },
      })
    );

  const startIndex = page * rowsPerPage;
  const currentPageData = useMemo(() => rows.slice(startIndex, startIndex + rowsPerPage), [startIndex, rows]);

  // 翻页：只有一页时不显示（按不动的箭头是噪音），改在卡片下面写一行「N 件」。
  const singlePage = rows.length <= rowsPerPage;
  const showPager = !singlePage;

  // 没有可列的东西（还没读到，或读到了一条都没有）时不画搜索框，表头由 tableSkin 收起。
  // 搜索不到不算：搜索框要留着改关键字。
  const nothing = !searching && !rows.length;
  // 导出的是列出来的这些，一条都没有就没有可导出的；「曾用过的全部」（onExportAll）不看当前列表，一直可以。
  const canExport = isCsv && (rows.length > 0 || Boolean(credentialExport?.onExportAll));
  // 「選択」：有行可选，或正在选（好退出）
  const showSelect = canSelect && (selecting || rows.length > 0);
  // 工具这一排里有东西才画（对选中行做的事都在「選択」之后）；还没读到时不画。
  const showTools = !(loading && nothing) && Boolean(canExport || callRefresh || showPager || showSelect);

  // 整页的列表（wholePage）这时和卡片式列表是同一个样子：还没读到是整页的转圈，一条都没有是原位的新增按钮和一句话。
  if (wholePage && nothing) {
    return (
      <ListEmpty loading={loading} onAdd={callAdd}>
        {t('bizui.table.empty')}
      </ListEmpty>
    );
  }

  return (
    <Stack
      sx={{
        ...tableGroundSx,
        ...(wholePage && wholePageGroundSx),
        ...(below && { pb: 0 }),
      }}
    >
      <ThemeProvider theme={getMuiTheme()}>
        <Box sx={tableInsetSx}>
          <MUIDataTable
            ref={ref}
            key={refreshTb}
            data={currentPageData}
            title={
              <Box>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    flexDirection: 'column',
                    mb: 2,
                  }}
                >
                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      width: '100%',
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        flexDirection: 'row',
                      }}
                    >
                      {isBack && (
                        <BackButton
                          size="small"
                          onClick={onBack || (() => window.history.back())}
                          sx={{ color: 'text.primary' }}
                        ></BackButton>
                      )}

                      {text && <Typography sx={tableTitleSx}>{text}</Typography>}
                    </Box>
                    {/* 新增在第一行的右端：有搜索框就跟在搜索框后面，没有（群组里的成员、没有可列的）就在标题这一行 */}
                    {callAdd && (!callSearch || nothing) && <AddButton onClick={callAdd} />}
                  </Box>
                  {/* 搜索框是列表的第一行，占满宽度（与卡片式列表同一个位置） */}
                  {callSearch && !nothing && (
                    <Box sx={{ width: '100%', mt: wholePage ? 0 : 1 }}>
                      <DataSearch
                        callSearch={(text) => {
                          setSearching(Boolean(text));
                          callSearch(text);
                        }}
                        placeholder={searchPlaceholder}
                        onAdd={callAdd}
                      />
                    </Box>
                  )}
                </Box>

                <Box
                  sx={{
                    display: showTools ? 'flex' : 'none',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    minHeight: 44,
                  }}
                >
                  <Box sx={toolbarSx}>
                    {/* 对选中的行做的事（连携、发钥匙、删除）只在多选时出现 */}
                    {isBind && selecting && (
                      <Tooltip title={t('bizui.table.linkOtherDevices')}>
                        <IconButton
                          sx={toolButtonSx}
                          onClick={() => {
                            if (callBind) callBind();
                          }}
                        >
                          <LinkIcon />
                        </IconButton>
                      </Tooltip>
                    )}
                    {isKey && selecting && (
                      <Tooltip title={t('bizui.table.issueKey')}>
                        <IconButton
                          sx={toolButtonSx}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (btnCallKey) btnCallKey(selectedRows);
                          }}
                          onMouseDown={(event) => event.stopPropagation()}
                          onMouseUp={(event) => event.stopPropagation()}
                        >
                          <KeyIcon />
                        </IconButton>
                      </Tooltip>
                    )}
                    {canExport && credentialExport && <CredentialExportMenu data={rows} {...credentialExport} />}
                    {canExport && !credentialExport && (
                      <ExportMenu
                        options={['CSV', 'Excel'].map((label) => ({
                          label,
                          onSelect: () =>
                            onCsvClick
                              ? onCsvClick(label === 'CSV')
                              : gUtils.csvUtils.downloadLists(rows, label === 'CSV'),
                        }))}
                      />
                    )}
                    {isDel && selecting && (
                      <Tooltip title={t('bizui.common.delete')}>
                        <span>
                          <IconButton
                            sx={{ ...toolButtonSx, ...(selectedRows.length > 0 && dangerToolSx) }}
                            disabled={selectedRows.length === 0 || deleting}
                            onClick={(event) => {
                              event.stopPropagation();
                              setDeleteOpen(true);
                            }}
                            onMouseDown={(event) => event.stopPropagation()}
                            onMouseUp={(event) => event.stopPropagation()}
                          >
                            {deleting ? <CircularProgress size={18} /> : <DeleteIcon />}
                          </IconButton>
                        </span>
                      </Tooltip>
                    )}
                    {selecting && selectedRows.length > 0 && (
                      <Typography sx={toolbarNoteSx}>
                        {t('bizui.table.selected', { count: selectedRows.length })}
                      </Typography>
                    )}
                    {callRefresh && (
                      <Tooltip title={t('bizui.table.refresh')}>
                        <IconButton sx={toolButtonSx} onClick={callRefresh}>
                          <RefreshIcon />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {showPager && (
                      <TablePagination
                        component="div"
                        count={rows.length}
                        page={page}
                        rowsPerPage={rowsPerPage}
                        rowsPerPageOptions={[rowsPerPage]}
                        onPageChange={(_, newPage) => setPage(newPage)}
                        labelDisplayedRows={({ from, to, count }) => `${from}-${to}/${count}`}
                        getItemAriaLabel={(type) =>
                          t(type === 'next' ? 'bizui.table.nextPage' : 'bizui.table.previousPage')
                        }
                      />
                    )}
                    {showSelect && (
                      <Button
                        disableRipple
                        sx={textToolSx}
                        onClick={() => {
                          setSelecting(!selecting);
                          setGlobalSelectedIndices(new Set());
                          setDeleteOpen(false);
                        }}
                      >
                        {t(selecting ? 'bizui.table.done' : 'bizui.table.select')}
                      </Button>
                    )}
                  </Box>
                </Box>
                {caption && <Typography sx={tableCaptionSx}>{caption}</Typography>}
              </Box>
            }
            columns={columns}
            options={{
              // 翻页只放在工具栏那一排，表格下面不再重复一个
              customFooter: () => null,
              elevation: 0,
              print: false,
              download: false,
              rowHover: false,
              filter: false,
              selectableRows: selecting ? selectableRows : 'none',
              // 多选时点整行就是勾选，不进详情
              selectableRowsOnClick: selecting,
              pagination: false,
              search: false,
              viewColumns: false,
              responsive: 'vertical',
              rowsSelected: (() => {
                const endIndex = startIndex + rowsPerPage;
                const currentPageSelected = [];
                for (let globalIndex of globalSelectedIndices) {
                  if (globalIndex >= startIndex && globalIndex < endIndex) {
                    currentPageSelected.push(globalIndex - startIndex);
                  }
                }
                return currentPageSelected;
              })(),
              selectToolbarPlacement: 'none',
              customToolbarSelect: () => {},
              setTableProps: () => ({
                size: 'small',
                sx: { width: '100%' },
              }),
              onRowSelectionChange: (currentSelectedRows, allSelectedRows, rowsSelected) => {
                const globalIndices = rowsSelected.map((relativeIndex) => startIndex + relativeIndex);
                let filteredGlobalIndices = globalIndices;
                if (rowSelectable) {
                  filteredGlobalIndices = globalIndices.filter((globalIndex) =>
                    rowSelectable(rows[globalIndex], globalIndex)
                  );
                }
                setGlobalSelectedIndices((prevGlobal) => {
                  const newGlobal = new Set(prevGlobal);
                  for (let i = startIndex; i < startIndex + rowsPerPage && i < rows.length; i++) {
                    newGlobal.delete(i);
                  }
                  filteredGlobalIndices.forEach((index) => newGlobal.add(index));
                  return newGlobal;
                });
              },
              onRowClick: (rowData, rowMeta) => {
                if (selecting) return;
                const idx = startIndex + rowMeta.dataIndex;
                callRowClick && callRowClick(idx);
              },
              textLabels: {
                body: {
                  // not read yet is not "nothing here": say so only once the list has been read
                  noMatch: loading ? (
                    <CircularProgress size={20} />
                  ) : (
                    t(searching ? 'bizui.table.noMatch' : 'bizui.table.empty')
                  ),
                  toolTip: t('bizui.table.sort'),
                },
              },
            }}
          />
          {singlePage && rows.length > 0 && (
            <Typography sx={tableNoteSx}>{t('bizui.table.total', { count: rows.length })}</Typography>
          )}
        </Box>
        {below}
        {/* 删除确认。放在表格外面：表格库会把工具栏那一块画两遍（一遍给读屏用），放在里面菜单就会弹出两个 */}
        {deleteNote ? (
          <Sheet
            danger
            open={deleteOpen}
            title={t('bizui.table.selected', { count: selectedRows.length })}
            confirmLabel={t('bizui.common.delete')}
            canConfirm={selectedRows.length > 0}
            onClose={() => setDeleteOpen(false)}
            onConfirm={confirmDelete}
          >
            <SheetText>{deleteNote}</SheetText>
          </Sheet>
        ) : (
          <ActionMenu
            open={deleteOpen}
            title={t('bizui.table.selected', { count: selectedRows.length })}
            onClose={() => setDeleteOpen(false)}
          >
            <ActionMenuItem danger disabled={selectedRows.length === 0} onClick={confirmDelete}>
              {t('bizui.common.delete')}
            </ActionMenuItem>
          </ActionMenu>
        )}
      </ThemeProvider>
    </Stack>
  );
}
