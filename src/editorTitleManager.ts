import * as vscode from 'vscode';
import { discoverWindows } from './windowDiscovery';
import { switchToWindow } from './windowSwitcher';
import { WindowInfo } from './types';

const MAX_SLOTS = 10;

export class EditorTitleManager {
  private disposables: vscode.Disposable[] = [];
  private windowData: WindowInfo[] = [];
  private warnedAboutPermission = false;

  constructor(_context: vscode.ExtensionContext) {
    for (let i = 0; i < MAX_SLOTS; i++) {
      const idx = i;
      const handler = () => {
        const win = this.windowData[idx];
        if (win) {
          switchToWindow(win.title, win.pid, win.windowIndex).catch((err: any) => {
            vscode.window.showErrorMessage(`Failed to switch: ${err.message}`);
          });
        }
      };
      this.disposables.push(
        vscode.commands.registerCommand(`switchItEasy.slot${idx}`, handler),
        vscode.commands.registerCommand(`switchItEasy.slot${idx}cur`, handler),
      );
    }
  }

  async refresh(): Promise<void> {
    let windows: WindowInfo[];
    try {
      windows = await discoverWindows();
    } catch (err: any) {
      // switch_window exits with 2 when Accessibility permission is missing
      if (err?.code === 2 && !this.warnedAboutPermission) {
        this.warnedAboutPermission = true;
        const open = 'Open Settings';
        vscode.window.showWarningMessage(
          `Switch It Easy needs Accessibility permission. Enable ${vscode.env.appName} in System Settings > Privacy & Security > Accessibility.`,
          open,
        ).then(choice => {
          if (choice === open) {
            vscode.env.openExternal(vscode.Uri.parse('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'));
          }
        });
      }
      windows = [];
    }

    this.windowData = windows;

    for (let i = 0; i < MAX_SLOTS; i++) {
      const win = windows[i];
      const visible = !!win;
      const current = visible && win.isCurrent;
      vscode.commands.executeCommand('setContext', `switchItEasy.slot${i}visible`, visible);
      vscode.commands.executeCommand('setContext', `switchItEasy.slot${i}current`, current);
    }
  }

  dispose(): void {
    for (let i = 0; i < MAX_SLOTS; i++) {
      vscode.commands.executeCommand('setContext', `switchItEasy.slot${i}visible`, false);
      vscode.commands.executeCommand('setContext', `switchItEasy.slot${i}current`, false);
    }
    this.disposables.forEach(d => d.dispose());
    this.disposables = [];
  }
}
