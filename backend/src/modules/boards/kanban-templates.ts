import type { KanbanTemplate } from '../../common/types/api-contracts.js';
import type { ColumnStatus } from '../../generated/prisma/client.js';

export const kanbanTemplates = {
  blank: [],
  personal: [
    { name: 'Cần làm', status: 'todo' },
    { name: 'Đang làm', status: 'progress' },
    { name: 'Hoàn thành', status: 'done' },
  ],
  software: [
    { name: 'Backlog', status: 'backlog' },
    { name: 'Sẵn sàng', status: 'todo' },
    { name: 'Đang làm', status: 'progress' },
    { name: 'Chờ review', status: 'review' },
    { name: 'Hoàn thành', status: 'done' },
  ],
  content: [
    { name: 'Ý tưởng', status: 'backlog' },
    { name: 'Đang soạn', status: 'progress' },
    { name: 'Duyệt nội dung', status: 'review' },
    { name: 'Đã lên lịch', status: 'todo' },
    { name: 'Đã xuất bản', status: 'done' },
  ],
  operations: [
    { name: 'Tiếp nhận', status: 'todo' },
    { name: 'Đang xử lý', status: 'progress' },
    { name: 'Chờ phản hồi', status: 'review' },
    { name: 'Đã xử lý', status: 'done' },
  ],
} as const satisfies Record<KanbanTemplate, readonly { name: string; status: ColumnStatus }[]>;
