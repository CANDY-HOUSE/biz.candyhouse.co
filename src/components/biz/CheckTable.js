import { useTranslation } from 'react-i18next';
import React, { useMemo, useState } from 'react';
import MUIDataTable from 'mui-datatables';
import { ThemeProvider, useTheme } from '@mui/material/styles';
import { capsuleButtonSx, tableTheme, tableTitleSx } from '@/components/biz/device/tableSkin';
import { Button, Box, Typography } from '@mui/material';
import { Wifi } from '@mui/icons-material';
import { DataSearch } from '@/components/biz/device/DataSearch';
import { LoadingButton } from '@mui/lab';

const CheckTable = ({
  title,
  titleKey,
  data,
  loadingAble,
  setOpenModal,
  handleCheck,
  isWifi = false,
  selectableRows = 'multiple', // 改为更明确的值
  useCustomSelection = false,
  customColumns = [],
  isMobile = false,
}) => {
  const { t } = useTranslation();
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  const ndata = useMemo(() => {
    return isWifi ? data.map((obj) => ({ ...obj, wifiState: obj.stateInfo.wm2State })) : data;
  }, [data, isWifi]);

  const outerTheme = useTheme();

  // 外观在 tableSkin.js；这里只加这张表自己的：选中的行不变色（看勾选），手机上收紧间距
  const getMuiTheme = () =>
    tableTheme(outerTheme, {
      MUIDataTableBodyRow: {
        styleOverrides: {
          root: { '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: 'transparent !important' } },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            height: 48,
            ...(isMobile && {
              padding: '0px',
              fontSize: '0.8rem',
              maxWidth: '280px',
              wordWrap: 'break-word',
              wordBreak: 'break-all',
              whiteSpace: 'normal',
            }),
          },
        },
      },
      MUIDataTableSelectCell: {
        styleOverrides: { root: { ...(isMobile && { paddingLeft: 0, paddingRight: 0 }) } },
      },
      // the title and the search box are drawn above the table, like every list
      MUIDataTableToolbar: { styleOverrides: { root: { display: 'none' } } },
    });

  const deviceColumns = [
    {
      name: 'deviceName',
      label: t('contacts.deviceName'),
      options: {
        customBodyRenderLite: (dataIndex) => {
          const rowData = ndata[dataIndex];
          if (isWifi) {
            return (
              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ mr: '10px' }}>{rowData.deviceName}</Typography>
                <Wifi
                  style={{
                    color: rowData.wifiState ? '#28aeb1' : '#999',
                  }}
                />
              </Box>
            );
          } else {
            return <Typography>{rowData.deviceName}</Typography>;
          }
        },
      },
    },
  ];

  return (
    <Box>
      <ThemeProvider theme={getMuiTheme()}>
        <Typography sx={{ ...tableTitleSx, mb: '12px' }}>{titleKey ? t(titleKey) : title}</Typography>
        <Box sx={{ mb: '12px' }}>
          <DataSearch callSearch={setQuery} />
        </Box>
        <MUIDataTable
          columns={customColumns.length > 0 ? customColumns : deviceColumns}
          data={ndata}
          options={{
            setRowProps: (row, dataIndex, _rowIndex) => {
              return {
                key: row.deviceUUID || dataIndex, // 假设 deviceUUID 是唯一的
              };
            },
            isRowSelectable: (dataIndex, _selectedRows) => {
              // 在全體卡片才要有認證機器的WiFi顯示
              if (isWifi) {
                const row = ndata[dataIndex];
                return typeof row.wifiState === 'string' ? row.wifiState === 'true' : row.wifiState;
              } else {
                return true;
              }
            },
            onTableChange: (action, tableState) => {
              console.log('数据变化了', action, tableState);
            },
            selectToolbarPlacement: 'none',
            responsive: 'standard',
            filter: false,
            search: false,
            searchText: query,
            print: false,
            download: false,
            viewColumns: false,
            customToolbar: null,
            pagination: true,
            rowsPerPage: 10,
            rowsPerPageOptions: [5, 8, 10],
            elevation: 0,
            selectableRows: selectableRows,
            onRowSelectionChange: (currentRowsSelected, allSelected, rowsSelected) => {
              if (useCustomSelection) {
                // 客製化
                setSelected(rowsSelected.map((index) => ndata[index]));
              } else {
                // 預設
                setSelected(allSelected?.map(({ index }) => ndata[index]));
              }
            },
            setTableProps: () => {
              return {
                size: 'small',
              };
            },
            tableBodyHeight: '50vh',
            textLabels: {
              body: { noMatch: t(query ? 'contacts.noResults' : 'bizui.table.empty'), toolTip: t('contacts.sort') },
              pagination: {
                next: t('contacts.nextPage'),
                previous: t('contacts.previousPage'),
                rowsPerPage: t('contacts.rowsPerPage'),
                displayRows: '/',
              },
            },
          }}
        />
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'flex-end',
            mt: '10px',
          }}
        >
          <Button
            size="small"
            sx={{ mr: '10px' }}
            onClick={() => {
              setOpenModal(false);
            }}
          >
            {t('deviceMember.opt.cancel')}
          </Button>
          {loadingAble ? (
            <LoadingButton
              loading={loading}
              disabled={selected.length === 0}
              disableElevation
              size="small"
              variant="outlined"
              sx={capsuleButtonSx}
              onClick={() => {
                setLoading(true);
                handleCheck(selected, (_res) => {
                  setLoading(false);
                });
              }}
            >
              {t('deviceMember.opt.ok')}
            </LoadingButton>
          ) : (
            <Button
              disabled={selected.length === 0}
              disableElevation
              size="small"
              variant="outlined"
              sx={capsuleButtonSx}
              onClick={() => {
                handleCheck(selected);
              }}
            >
              {t('deviceMember.opt.ok')}
            </Button>
          )}
        </Box>
      </ThemeProvider>
    </Box>
  );
};

export default CheckTable;
