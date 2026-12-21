export interface WindowInfo {
  title: string;
  workspaceName: string;
  isCurrent: boolean;
  pid?: number;
  windowIndex?: number;
  color?: string; // Peacock color from the shared registry
  uri?: string; // set for windows on other desktops, which are focused through VS Code
  workspaceFile?: boolean;
}

// A title bar position and the workspace that owns it. window is set while that workspace is open.
export interface SlotInfo {
  name: string;
  color?: string;
  window?: WindowInfo;
}
