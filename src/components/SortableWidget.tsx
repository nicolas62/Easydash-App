import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface SortableWidgetProps {
    id: string;
    size: 'small' | 'medium' | 'large' | 'wide';
    isEditMode: boolean;
    children: React.ReactNode;
}

const SortableWidget = React.memo(({ id, size, isEditMode, children }: SortableWidgetProps) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({
        id: id,
        disabled: !isEditMode,
    });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 100 : undefined,
        opacity: isDragging ? 0.5 : 1,
    };

    const sizeClasses = {
        small: 'col-span-1 row-span-1',
        medium: 'col-span-2 row-span-1',
        large: 'col-span-2 row-span-2',
        wide: 'col-span-2 sm:col-span-3 row-span-1',
    };

    // Drag & drop only exists in edit mode. Outside of it:
    // - no role="button" aria-disabled wrapper (screen readers announced every widget as a
    //   disabled button, and the widget itself was reported as not clickable);
    // - no touch-action: none, so that a swipe starting on a widget scrolls the dashboard.
    return (
        <div
            ref={setNodeRef}
            style={style}
            {...(isEditMode ? attributes : {})}
            {...(isEditMode ? listeners : {})}
            className={`${sizeClasses[size] || sizeClasses.small}${isEditMode ? ' touch-none' : ''}`}
        >
            {children}
        </div>
    );
});

SortableWidget.displayName = 'SortableWidget';
export default SortableWidget;
