export type ProjectRole = "OWNER" | "MEMBER" | "VIEWER";
export type KanbanTemplate = "blank" | "personal" | "software" | "content" | "operations";

export type HttpErrorResponse = {
  statusCode: number;
  error: string;
  message: string;
  code?: string;
  details?: string[];
};
