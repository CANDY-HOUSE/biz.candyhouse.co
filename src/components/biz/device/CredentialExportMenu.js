import { logOperationFailure } from '@/services/operationFailure';
import React from 'react';
import ExportMenu from '@/components/ExportMenu';
import { downloadCredentials } from '@/utils/credentialExport';
import { useTranslation } from 'react-i18next';

const formats = ['csv', 'excel', 'json'];
const formatName = (format) => (format === 'excel' ? 'Excel' : format.toUpperCase());

export default function CredentialExportMenu({ data, type, onExportAll, isExporting = false }) {
  const { t } = useTranslation();

  const exportAs = (format, all) => async () => {
    try {
      if (all) {
        await onExportAll(format);
      } else {
        downloadCredentials(data, type, format);
      }
    } catch {
      logOperationFailure('CredentialExportMenu.export');
    }
  };
  const scopes = onExportAll ? [t('csv.export.currentData'), t('csv.export.allUsedCards')] : [null];
  const options = scopes.flatMap((scope, all) =>
    formats.map((format) => ({
      label: scope ? `${scope} · ${formatName(format)}` : formatName(format),
      onSelect: exportAs(format, all === 1),
    }))
  );

  return <ExportMenu options={options} disabled={isExporting} />;
}
