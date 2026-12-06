import BackButton from '@/components/BackButton';
import { ThemeProvider, useTheme } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import MUIDataTable from 'mui-datatables';
import LinkIcon from '@mui/icons-material/LinkRounded';
import DeleteIcon from '@mui/icons-material/DeleteOutlineRounded';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { gUtils } from '@/utils/gUtils';
import KeyIcon from '@mui/icons-material/VpnKeyOutlined';
import RefreshIcon from '@mui/icons-material/RefreshRounded';
import { AddButton, DataSearch } from './DataSearch';
import ListEmpty from '@/components/ListEmpty';
import TablePagination from '@mui/material/TablePagination';
import { Box, Button, CircularProgress, Stack, IconButton, Tooltip, Typography } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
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

const CustomPagination = ({
  hasNext,
  count,
  page,
  rowsPerPage,
  onChangePage,
  onChangeRowsPerPage,
  rowsPerPageOptions,
  showCount = false,
}) => {
  const { t } = useTranslation();
  const isDisable = showCount ? (page + 1) * rowsPerPage >= count : !hasNext;

  return (
    <TablePagination
      component="div"
      count={count}
      page={page}
      rowsPerPage={rowsPerPage}
      rowsPerPageOptions={rowsPerPageOptions || [50]}
      onPageChange={(_, newPage) => onChangePage(newPage)}
      onRowsPerPageChange={(event) => onChangeRowsPerPage(parseInt(event.target.value, 10))}
      nextIconButtonProps={{ disabled: isDisable }}
      backIconButtonProps={{ disabled: page === 0 }}
      labelRowsPerPage={t('bizui.table.rowsPerPage')}
      labelDisplayedRows={({ from, to, count }) => `${from}-${to}${showCount ? '/' + count : ''}`}
    />
  );
};

export default function DataTable({
  data,
  text,
  columns,
  callRowClick,
  callAdd,
  callBind,
  callDelData,
  callSearch,
  searchPlaceholder,
  selectableRows = 'multiple',
  isKey = false,
  isDel = true,
  isCsv = true,
  onCsvClick = null,
  toolbarActions = null,
  credentialExport = null,
  isBind = true,
  isBack = false,
  wholePage = false,
  onBack,
  isHideToolBar = false,
  adjustToolBar = false,
  btnCallKey,
  rowSelectable = undefined,
  isShowFooter = true,
  rowsPerPageOptions = undefined,
  ref = null,
  refreshTb = 0x23,
  callSelects,
  callRefresh,
  caption = null,
  below = null,
  loading = false,
  rowHeight = 'default',
  onPageConfChange = null,
  hasNext = false,
}) {
  const { t } = useTranslation();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedRows, setSelectedRows] = useState([]);
  // 多选：平时不显示勾选圈，行是干净的；点「選択」才出现勾选圈和删除，点「完了」收起并清掉已选的
  // 能多选、并且选了有事可做（删除、发钥匙、连携，或页面自己要用选中的行）才有「選択」
  const canSelect = selectableRows !== 'none' && Boolean(isDel || isKey || isBind || callSelects);
  const [selecting, setSelecting] = useState(false);
  // 正在搜索吗：没有行时，搜索中说「検索結果は０件です」，没在搜索说「まだありません」
  const [searching, setSearching] = useState(false);
  const [key, setKey] = useState(undefined);
  const [globalSelectedIndices, setGlobalSelectedIndices] = useState(new Set());
  const defaultPageConf = {
    page: 0,
    rowsPerPage: onPageConfChange ? 50 : 100,
  };
  const [pageConf, setPageConf] = useState({ ...defaultPageConf });
  const [sortableData, setSortableData] = useState(data);

  // 当原始数据变化时更新可排序数据
  useEffect(() => {
    setSortableData(data);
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

  useEffect(() => {
    const selectedData = Array.from(globalSelectedIndices)
      .filter((index) => index < sortableData.length)
      .map((index) => sortableData[index])
      .filter(Boolean);
    setSelectedRows(selectedData);
  }, [globalSelectedIndices, sortableData]);

  useEffect(() => {
    if (callSelects) callSelects(selectedRows);
  }, [selectedRows]);

  useEffect(() => {
    setDeleteOpen(false);
    setGlobalSelectedIndices(new Set());
    setKey(refreshTb);
    setPageConf({ ...defaultPageConf });
  }, [refreshTb]);

  // 删除选中的行：先从底部弹出菜单确认
  const confirmDelete = () => {
    setDeleteOpen(false);
    if (selectedRows.length > 0 && callDelData) callDelData(selectedRows);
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
              marginBottom: adjustToolBar ? '-30px' : '0px',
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

  const currentPageData = useMemo(() => {
    const startIndex = pageConf.page * pageConf.rowsPerPage;
    const endIndex = Math.min(startIndex + pageConf.rowsPerPage, sortableData.length);
    return sortableData.slice(startIndex, endIndex);
  }, [pageConf, sortableData]);

  const onChangePage = useCallback(
    (newPage) => {
      const updatedPageConf = {
        ...pageConf,
        page: newPage,
      };
      if (onPageConfChange) {
        onPageConfChange({
          old: pageConf,
          new: updatedPageConf,
          cb: () => {
            setPageConf(updatedPageConf);
          },
        });
      } else {
        setPageConf(updatedPageConf);
      }
    },
    [pageConf, onPageConfChange]
  );

  const onChangeRowsPerPage = useCallback();

  // 翻页：只有一页时不显示（按不动的箭头是噪音），改在卡片下面写一行「N 件」。
  // 向服务器一页页取的表（onPageConfChange）不知道总数，翻页一直显示。
  const singlePage = onPageConfChange === null && sortableData.length <= pageConf.rowsPerPage;
  const showPager = isShowFooter && !singlePage;

  // 整页的列表（wholePage）一条都没有时，和卡片式列表的空状态是同一个：
  // 没有搜索框、工具和表头，只有原位的新增按钮和一句话。搜索不到不算空，搜索框要留着改关键字。
  if (wholePage && !loading && !searching && !data?.length) {
    return <ListEmpty onAdd={callAdd}>{t('bizui.table.empty')}</ListEmpty>;
  }

  return (
    <Stack
      sx={{
        ...tableGroundSx,
        ...(wholePage && wholePageGroundSx),
        ...(adjustToolBar && { mt: '20px' }),
        ...(below && { pb: 0 }),
      }}
    >
      <ThemeProvider theme={getMuiTheme()}>
        <Box sx={tableInsetSx}>
          <MUIDataTable
            ref={ref}
            key={key ?? 0x888}
            data={currentPageData}
            title={
              <Box>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    flexDirection: 'column',
                    mb: 1,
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
                    {/* 新增在第一行的右端：有搜索框就跟在搜索框后面，没有（群组里的成员）就在标题这一行 */}
                    {callAdd && !callSearch && <AddButton onClick={callAdd} />}
                  </Box>
                  {/* 搜索框是列表的第一行，占满宽度（与卡片式列表同一个位置） */}
                  {callSearch && (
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
                    display:
                      isBind || isKey || isCsv || isDel || callSearch || isShowFooter || toolbarActions
                        ? 'flex'
                        : 'none',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    minHeight: 44,
                  }}
                >
                  {isBind || isKey || isCsv || isDel || callSearch || toolbarActions ? (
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
                      {isCsv && credentialExport && <CredentialExportMenu data={sortableData} {...credentialExport} />}
                      {isCsv && !credentialExport && (
                        <ExportMenu
                          options={['CSV', 'Excel'].map((label) => ({
                            label,
                            onSelect: () =>
                              onCsvClick
                                ? onCsvClick(label === 'CSV')
                                : gUtils.csvUtils.downloadLists(sortableData, label === 'CSV'),
                          }))}
                        />
                      )}
                      {toolbarActions}
                      {isDel && selecting && (
                        <Tooltip title={t('bizui.common.delete')}>
                          <span>
                            <IconButton
                              sx={{ ...toolButtonSx, ...(selectedRows.length > 0 && dangerToolSx) }}
                              disabled={selectedRows.length === 0}
                              onClick={(event) => {
                                event.stopPropagation();
                                setDeleteOpen(true);
                              }}
                              onMouseDown={(event) => event.stopPropagation()}
                              onMouseUp={(event) => event.stopPropagation()}
                            >
                              <DeleteIcon />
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
                  ) : (
                    <Box />
                  )}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {showPager && (
                      <CustomPagination
                        hasNext={hasNext}
                        count={sortableData.length}
                        showCount={onPageConfChange === null}
                        page={pageConf.page}
                        rowsPerPage={pageConf.rowsPerPage}
                        rowsPerPageOptions={rowsPerPageOptions || [pageConf.rowsPerPage]}
                        onChangePage={onChangePage}
                        onChangeRowsPerPage={onChangeRowsPerPage}
                      />
                    )}
                    {canSelect && (selecting || sortableData.length > 0) && (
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
              // selectableRowsHeader:isRowSelect===undefined?true:false,
              search: false,
              viewColumns: false,
              responsive: 'vertical',
              filterType: 'checkbox',
              rowsSelected: (() => {
                const page = pageConf.page || 0;
                const rowsPerPage = pageConf.rowsPerPage || 50;
                const startIndex = page * rowsPerPage;
                const endIndex = Math.min(startIndex + rowsPerPage, sortableData.length);
                const currentPageSelected = [];
                for (let globalIndex of globalSelectedIndices) {
                  if (globalIndex >= startIndex && globalIndex < endIndex) {
                    currentPageSelected.push(globalIndex - startIndex);
                  }
                }
                return currentPageSelected;
              })(),
              rowsPerPage: pageConf.rowsPerPage,
              rowsPerPageOptions: rowsPerPageOptions ?? [pageConf.rowsPerPage], // 提供给用户的每页行数选项
              selectToolbarPlacement: 'none',
              customToolbarSelect: () => {},
              setTableProps: () => ({
                size: 'small',
                sx: { width: '100%' },
              }),
              onRowSelectionChange: (currentSelectedRows, allSelectedRows, rowsSelected) => {
                const page = pageConf.page || 0;
                const rowsPerPage = pageConf.rowsPerPage || 50;
                const startIndex = page * rowsPerPage;
                const globalIndices = rowsSelected.map((relativeIndex) => startIndex + relativeIndex);
                let filteredGlobalIndices = globalIndices;
                if (rowSelectable) {
                  filteredGlobalIndices = globalIndices.filter((globalIndex) =>
                    rowSelectable(sortableData[globalIndex], globalIndex)
                  );
                }
                setGlobalSelectedIndices((prevGlobal) => {
                  const newGlobal = new Set(prevGlobal);
                  for (let i = startIndex; i < startIndex + rowsPerPage && i < sortableData.length; i++) {
                    newGlobal.delete(i);
                  }
                  filteredGlobalIndices.forEach((index) => newGlobal.add(index));
                  return newGlobal;
                });
              },
              onRowClick: (rowData, rowMeta) => {
                if (selecting) return;
                const idx = pageConf.page * pageConf.rowsPerPage + rowMeta.dataIndex;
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
                pagination: {
                  next: t('bizui.table.nextPage'),
                  previous: t('bizui.table.previousPage'),
                  rowsPerPage: t('bizui.table.rowsPerPage'),
                  displayRows: '/',
                },
              },
            }}
          />
          {isShowFooter && singlePage && sortableData.length > 0 && (
            <Typography sx={tableNoteSx}>{t('bizui.table.total', { count: sortableData.length })}</Typography>
          )}
        </Box>
        {below}
        {/* 删除确认。放在表格外面：表格库会把工具栏那一块画两遍（一遍给读屏用），放在里面菜单就会弹出两个 */}
        <ActionMenu
          open={deleteOpen}
          title={t('bizui.table.selected', { count: selectedRows.length })}
          onClose={() => setDeleteOpen(false)}
        >
          <ActionMenuItem danger disabled={selectedRows.length === 0} onClick={confirmDelete}>
            {t('bizui.common.delete')}
          </ActionMenuItem>
        </ActionMenu>
      </ThemeProvider>
    </Stack>
  );
}
