import React, { useContext, useRef } from 'react';
import { Box } from '@mui/material';
import { parse } from 'papaparse';
import FileUploadIcon from '@mui/icons-material/FileUpload';

import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import { LoadingButton } from '@mui/lab';
import { capsuleButtonSx } from './tableSkin';
import { SheetAction, SheetLabel, SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';

// 卡片管理頁的CSV登錄功能

const transformExcelData = (excelData) => {
  if (!Array.isArray(excelData) || excelData.length === 0) {
    return [];
  }

  // 取得表头
  const headers = excelData[0];

  // 取得数据行，并转换为对象格式
  const csvData = excelData.slice(1).map((row) => {
    let rowData = {};
    headers.forEach((header, index) => {
      rowData[header] = row[index];
    });
    return rowData;
  });

  return csvData;
};

// failed(error)：文件读不出来时调用，带着原因。
const uploadCsv = async (e, set, failed) => {
  e.preventDefault();
  const input = e.target;
  const file = input.files[0];
  if (!file) return;

  const fileExtension = file.name.split('.').pop().toLowerCase();
  console.log('获取当前文件名', fileExtension);
  let rows;
  try {
    if (fileExtension === 'csv') {
      const text = await file.text();
      const { data, errors } = parse(text, { header: true, skipEmptyLines: true });
      // 只有一列猜不出分隔符、某行少了后面的列，都照常读；引号不成对、某行多出列时内容已经错位，不能用。
      const error = errors.find((it) => it.type === 'Quotes' || it.code === 'TooManyFields');
      if (error) {
        throw Object.assign(new Error(`${error.message} (line ${error.row + 2})`), { code: error.code });
      }
      console.log('获取到的CSV数据', data);
      rows = data;
    } else if (fileExtension === 'xlsx' || fileExtension === 'xls') {
      const data = new Uint8Array(await file.arrayBuffer());
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      let jsonData = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        blankrows: false,
      });
      console.log('获取到的XLS数据', jsonData);
      rows = transformExcelData(jsonData);
      console.log('获取到的csvData数据', rows);
    } else {
      throw new Error(`Unsupported file type: .${fileExtension}`);
    }
  } catch (error) {
    failed(error);
  }

  input.value = null;
  if (rows) set(rows);
};

// The popup behind 「一括登録・更新」: the templates to fill in, then the file to send. hint: what sending replaces.
function CsvUpload({ template, hint, setData }) {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const fileRef = useRef(null);
  useModalBar({ title: t('csv.upload.bulkRegister') });
  return (
    <>
      <Box>
        <SheetLabel>{t('csv.upload.template')}</SheetLabel>
        <Box sx={sheetCardSx}>
          <SheetAction onClick={() => gUtils.csvUtils.downloadTemplate(template, 'excel')}>
            {t('csv.upload.forWindows')}
          </SheetAction>
          <SheetAction onClick={() => gUtils.csvUtils.downloadTemplate(template, 'csv')}>
            {t('csv.upload.forMac')}
          </SheetAction>
        </Box>
      </Box>
      <Box>
        <Box sx={sheetCardSx}>
          <SheetAction onClick={() => fileRef.current.click()}>{t('csv.upload.bulkRegister')}</SheetAction>
        </Box>
        <SheetNote>{hint && `${t('csv.upload.notice')}\n${hint}`}</SheetNote>
      </Box>
      <input
        ref={fileRef}
        type="file"
        accept=".csv, .xlsx, .xls"
        hidden
        onChange={(e) =>
          uploadCsv(e, setData, (error) =>
            operationFailed('components/CSVHandler.read', error, t('peripheral.importReadFailed'))
          )
        }
      />
    </>
  );
}

// 「一括登録・更新」: opens the popup above. template: 'members', 'cards' or 'passcodes'. setData: called with the rows read from the chosen file.
export default function CSVHandler({ template, hint, setData, loading = false }) {
  const { setCustomModalOpen, setModalContent } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  return (
    <LoadingButton
      loading={loading}
      size="small"
      variant="outlined"
      sx={capsuleButtonSx}
      startIcon={<FileUploadIcon />}
      onClick={() => {
        setModalContent(<CsvUpload template={template} hint={hint} setData={setData} />);
        setCustomModalOpen(true);
      }}
    >
      {t('csv.upload.bulkRegister')}
    </LoadingButton>
  );
}
