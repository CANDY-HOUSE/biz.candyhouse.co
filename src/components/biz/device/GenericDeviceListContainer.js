import React, { useCallback, useRef, forwardRef, useImperativeHandle } from 'react';
import SesameFloatingAdd from './SesameFloatingAdd';
import SesameDeviceList from '@/components/personal/SesameDeviceList';
import useSearch from '@/hooks/useSearch';

/**
 * 通用设备列表容器组件。搜索按设备名过滤（useSearch）
 * @param {Object} props
 * @param {Array} props.dataSource - 设备数据源
 * @param {boolean} props.isEmpty - 没有任何设备（不是搜不到）：只显示提示，不显示搜索框
 * @param {Function} props.onDragEnd - 拖拽结束回调 (newData, oldIdx, newIdx) => void，传入则启用拖拽
 * @param {Function} props.onItemClick - 项目点击回调 (item, index) => void，传入则启用点击
 * @param {React.Component} props.popupComponent - 自定义弹窗内容组件
 * @param {Object} props.gIot - IoT 实例（可选）
 * @param {boolean} props.isMobile - 是否为移动端
 * @param {boolean} props.enableFloatingAdd - 是否启用浮动添加按钮，默认 true
 * @param {React.Ref} ref - 转发的 ref，可访问 floatingAddRef
 */
const GenericDeviceListContainer = forwardRef(
  (
    {
      dataSource = [],
      isEmpty,
      onDragEnd,
      onItemClick,
      popupComponent,
      gIot,
      isMobile = false,
      enableFloatingAdd = true,
      selectedUUID,
      fabSx,
    },
    ref
  ) => {
    const floatingAddRef = useRef(null);
    const { rows: displayData, setQuery } = useSearch(dataSource, (device) => device.deviceName);

    // 暴露 floatingAddRef 给父组件
    useImperativeHandle(ref, () => floatingAddRef.current);

    const handleRowClick = useCallback(
      (index) => {
        if (onItemClick) {
          const item = displayData[index];
          onItemClick(item, index);
        }
      },
      [displayData, onItemClick]
    );

    const handleDragEnd = useCallback(
      (newData, oldIdx, newIdx) => {
        if (onDragEnd) {
          onDragEnd(newData, oldIdx, newIdx);
        }
      },
      [onDragEnd]
    );

    // 根据是否传入回调函数来决定是否启用功能
    const enableDrag = Boolean(onDragEnd);

    const deviceListContent = (
      <SesameDeviceList
        devices={displayData}
        isEmpty={isEmpty}
        gIot={gIot}
        onDragEnd={enableDrag ? handleDragEnd : undefined}
        callSearch={setQuery}
        callRowClick={onItemClick ? handleRowClick : undefined}
        selectedUUID={selectedUUID}
      />
    );

    if (!enableFloatingAdd) {
      return deviceListContent;
    }

    return (
      <SesameFloatingAdd ref={floatingAddRef} isMobile={isMobile} popupComponent={popupComponent} fabSx={fabSx}>
        {deviceListContent}
      </SesameFloatingAdd>
    );
  }
);

GenericDeviceListContainer.displayName = 'GenericDeviceListContainer';

export default GenericDeviceListContainer;
