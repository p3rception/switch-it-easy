import { execFile } from 'child_process';
import * as path from 'path';
import * as vscode from 'vscode';
import { WindowInfo } from './types';

let binaryPath: string | undefined;

export function initSwitcher(extensionPath: string): void {
  binaryPath = path.join(extensionPath, 'bin', 'switch_window');
}

function run(file: string, args: string[], timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout }, (error) => {
      if (error) { reject(error); } else { resolve(); }
    });
  });
}

export function switchToWindow(win: WindowInfo): Promise<void> {
  // Window on the current desktop: raise it through Accessibility (~150ms).
  if (win.pid != null && win.windowIndex != null && binaryPath) {
    return run(binaryPath, ['raise', String(win.pid), String(win.windowIndex), win.title], 3000);
  }
  // Window on another desktop: opening its folder or workspace again makes VS Code focus
  // the existing window, and macOS switches to that window's desktop.
  if (win.uri) {
    const cli = path.join(vscode.env.appRoot, 'bin', 'code');
    return run(cli, [win.workspaceFile ? '--file-uri' : '--folder-uri', win.uri], 10000);
  }
  return Promise.reject(new Error(`No way to reach ${win.workspaceName}`));
}
