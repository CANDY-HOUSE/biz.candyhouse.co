import React, { useRef, forwardRef, useImperativeHandle } from 'react';
import AddSheet from './AddSheet';
import SesameDeviceList from '@/components/personal/SesameDeviceList';
import useSearch from '@/hooks/useSearch';

/**
 * 通用设备列表容器组件。搜索按设备名过滤（useSearch）
 * @param {Object} props
 * @param {Array} props.dataSource - 设备数据源
 * @param {Function} props.onDragEnd - 拖拽结束回调 (newData, oldIdx, newIdx) => void，传入则启用拖拽
 * @param {Function} props.onItemClick - 项目点击回调 (item) => void，传入则启用点击
 * @param {React.Component} props.popupComponent - 新增弹窗的内容；传入则搜索框后面有新增按钮
 * @param {Object} props.gIot - IoT 实例（可选）
 * @param {React.Ref} ref - 转发的 ref，可访问 addSheetRef
 */
const GenericDeviceListContainer = forwardRef(
  ({ dataSource = [], onDragEnd, onItemClick, popupComponent, gIot, selectedUUID }, ref) => {
    const addSheetRef = useRef(null);
    const { rows: displayData, query, setQuery } = useSearch(dataSource, (device) => device.deviceName);

    // 暴露 addSheetRef 给父组件
    useImperativeHandle(ref, () => addSheetRef.current);

    const deviceListContent = (
      <SesameDeviceList
        devices={displayData}
        gIot={gIot}
        // 搜尋中只看得到一部分裝置，排序會把這一部分當成全部，所以搜尋時不能拖曳
        onDragEnd={query ? undefined : onDragEnd}
        callSearch={setQuery}
        callAdd={popupComponent ? () => addSheetRef.current.handleOpen() : undefined}
        callRowClick={onItemClick}
        selectedUUID={selectedUUID}
      />
    );

    return (
      <AddSheet ref={addSheetRef} popupComponent={popupComponent}>
        {deviceListContent}
      </AddSheet>
    );
  }
);

GenericDeviceListContainer.displayName = 'GenericDeviceListContainer';

export default GenericDeviceListContainer;
