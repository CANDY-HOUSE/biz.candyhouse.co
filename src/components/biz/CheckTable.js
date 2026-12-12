import React, { useMemo, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import CheckRounded from '@mui/icons-material/CheckRounded';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import RadioButtonUncheckedRounded from '@mui/icons-material/RadioButtonUncheckedRounded';
import WifiRounded from '@mui/icons-material/WifiRounded';
import { useTranslation } from 'react-i18next';
import { DataSearch } from '@/components/biz/device/DataSearch';
import { emptyNoteSx, groupLabelSx } from '@/components/SettingsGroup';
import { sheetCardSx, useModalBar } from '@/components/Sheet';
import useSearch from '@/hooks/useSearch';
import { hoverSx, ios } from '@/theme/appHomeStyle';

const online = (item) => String(item.stateInfo?.wm2State) === 'true';

// One row of a pick list: a title, an optional grey line under it and a mark at the end.
// Pick many: a round check mark in front of every row. single (pick one): only the picked row is ticked, at the end.
export function CheckRow({ on, single, disabled, onClick, title, note, end }) {
  const Mark = on ? CheckCircleRounded : RadioButtonUncheckedRounded;
  return (
    <ButtonBase
      role={single ? 'radio' : 'checkbox'}
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        width: '100%',
        minHeight: 52,
        px: '16px',
        py: '8px',
        textAlign: 'left',
        '&.Mui-disabled': { opacity: (theme) => theme.palette.action.disabledOpacity },
        ...hoverSx({ bgcolor: ios.pressed }),
      }}
    >
      {!single && <Mark sx={{ flexShrink: 0, fontSize: 22, color: on ? ios.tint : ios.tertiaryLabel }} />}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontSize: { xs: 17, md: 16 }, color: ios.label }}>
          {title}
        </Typography>
        {note && (
          <Typography noWrap sx={{ fontSize: 13, color: ios.secondaryLabel }}>
            {note}
          </Typography>
        )}
      </Box>
      {end}
      {single && on && <CheckRounded sx={{ flexShrink: 0, fontSize: 22, color: ios.tint }} />}
    </ButtonBase>
  );
}

/**
 * The one picker of the global modal: devices or members as a grouped list with a search box; the modal's top bar
 * carries 「キャンセル」 and 「決定」.
 *
 * data            the rows (devices by default)
 * member          the rows are members: name with the mail address under it
 * selectableRows  'multiple' (default) or 'single'
 * isWifi          only readers that are online can be picked; the Wi-Fi mark shows which
 * handleCheck     (picked[, done]) — with loadingAble the bar shows progress until done() is called
 */
const CheckTable = ({ title, data = [], member, selectableRows = 'multiple', isWifi, loadingAble, handleCheck }) => {
  const { t } = useTranslation();
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const single = selectableRows === 'single';
  const idOf = (item) => (member ? item.subUUID : item.deviceUUID);
  const nameOf = (item) => (member ? item.employeeName : item.deviceName);
  const noteOf = (item) => (member ? item.employeeEmail : null);
  const pickable = (item) => !isWifi || online(item);
  const { rows, query, setQuery } = useSearch(data, (item) => [nameOf(item), noteOf(item)]);
  const chosen = useMemo(() => data.filter((item) => picked.includes(idOf(item))), [data, picked]);

  useModalBar({
    title,
    confirmLabel: t('deviceMember.opt.ok'),
    canConfirm: chosen.length > 0,
    busy,
    page: true,
    onConfirm: () => {
      if (!loadingAble) return handleCheck(chosen);
      setBusy(true);
      handleCheck(chosen, () => setBusy(false));
    },
  });

  const toggle = (id) =>
    setPicked((current) =>
      single ? [id] : current.includes(id) ? current.filter((it) => it !== id) : [...current, id]
    );
  const shown = rows.filter(pickable).map(idOf);
  const allShown = shown.length > 0 && shown.every((id) => picked.includes(id));

  return (
    <>
      {/* the search box (and the count of picked rows) stay at the top while the rows scroll under them: the box
          covers the sheet body's top padding (sticky offsets count from inside that padding) and the gap to the rows */}
      <Box
        sx={{
          position: 'sticky',
          top: '-16px',
          zIndex: 1,
          flexShrink: 0,
          mt: '-16px',
          mb: '-12px',
          pt: '16px',
          pb: '12px',
          bgcolor: ios.background,
        }}
      >
        <DataSearch callSearch={setQuery} />
        {!single && rows.length > 1 && (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: '12px', mb: '-6px' }}>
            <Typography sx={groupLabelSx}>{t('bizui.table.selected', { count: chosen.length })}</Typography>
            <ButtonBase
              disabled={shown.length === 0}
              onClick={() =>
                setPicked((current) =>
                  allShown ? current.filter((id) => !shown.includes(id)) : [...new Set([...current, ...shown])]
                )
              }
              sx={{ px: '16px', minHeight: 32, fontSize: 15, color: ios.tint }}
            >
              {t(allShown ? 'bizui.table.selectNone' : 'bizui.table.selectAll')}
            </ButtonBase>
          </Box>
        )}
      </Box>
      <Box role={single ? 'radiogroup' : undefined} sx={sheetCardSx}>
        {rows.length === 0 && <Box sx={emptyNoteSx}>{t(query ? 'bizui.table.noMatch' : 'bizui.table.empty')}</Box>}
        {rows.map((item) => {
          const id = idOf(item);
          const on = picked.includes(id);
          return (
            <CheckRow
              key={id}
              on={on}
              single={single}
              disabled={busy || !pickable(item)}
              onClick={() => toggle(id)}
              title={nameOf(item)}
              note={noteOf(item)}
              end={
                isWifi && (
                  <WifiRounded
                    sx={{ flexShrink: 0, fontSize: 20, color: online(item) ? ios.tint : ios.tertiaryLabel }}
                  />
                )
              }
            />
          );
        })}
      </Box>
    </>
  );
};

export default CheckTable;
