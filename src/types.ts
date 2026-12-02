export interface WindowInfo {
  title: string;
  workspaceName: string;
  isCurrent: boolean;
  pid?: number;
  windowIndex?: number;
  color?: string; // Peacock color from the shared registry
}
