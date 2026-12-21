import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';

export { arrayMove } from '@dnd-kit/sortable';

const modifiers = [restrictToVerticalAxis];
// 手指長按多久、可以晃多少才算拖曳；滑鼠移動多遠才算拖曳。全站的直向排序都是這一組。
const touchPress = { delay: 250, tolerance: 5 };
const mouseMove = { distance: 5 };

/**
 * 直向拖曳排序的外殼：全站只有這裡決定手勢。順序由呼叫端持有，這裡不存。
 * @param {Array<string|number>} ids 目前的順序
 * @param {boolean} keyboard 能不能用鍵盤排序；每個清單自己寫明
 * @param {(from: number, to: number) => void} [onMove] 放下後位置有變時呼叫
 */
export function VerticalSortable({ ids, keyboard, onMove, children }) {
  const keyboardSensor = useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: mouseMove }),
    useSensor(TouchSensor, { activationConstraint: touchPress }),
    keyboard ? keyboardSensor : null
  );
  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(active.id);
    const to = ids.indexOf(over.id);
    if (from >= 0 && to >= 0) onMove?.(from, to);
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={modifiers} onDragEnd={handleDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** 一列的排序接線，外加位移的 style；listeners / attributes 掛在哪裡由各列自己決定。不能排序的列兩者都是空的。 */
export function useSortableRow(id, disabled) {
  const row = useSortable({ id, disabled });
  return {
    ...row,
    attributes: disabled ? undefined : row.attributes,
    style: {
      transform: row.transform ? `translate3d(0, ${row.transform.y}px, 0)` : undefined,
      transition: row.transition,
    },
  };
}
