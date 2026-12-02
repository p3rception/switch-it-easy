import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { discoverWindows } from './windowDiscovery';
import { switchToWindow } from './windowSwitcher';
import { WindowInfo } from './types';

const MAX_SLOTS = 10;

// Fallback for windows without a Peacock color; same as the shipped slot SVGs.
const SLOT_COLORS = ['#E06C75', '#E5C07B', '#61AFEF', '#98C379', '#C678DD', '#56B6C2', '#D19A66', '#BE5046', '#528BFF', '#ABB2BF'];

const FONT = 'font-family="-apple-system, Helvetica Neue, Helvetica, sans-serif" font-size="12" font-weight="700" text-anchor="middle" dominant-baseline="central"';

// Squeezes the label to the icon width (Chromium supports textLength); a single
// character is left at its natural width instead of being stretched.
const fit = (label: string) => label.length > 1 ? ' textLength="15.4" lengthAdjust="spacingAndGlyphs"' : '';

const labelIcon = (color: string, label: string, current: boolean) => `<svg width="16" height="16" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
  <text x="8" y="7.2" ${FONT}${fit(label)} fill="${color}">${label}</text>${current ? `
  <rect x="1" y="14.3" width="14" height="1.7" rx="0.85" fill="${color}"/>` : ''}
</svg>
`;

// Letters and digits only, so the label needs no XML escaping.
export const slotLabel = (workspaceName: string) =>
  workspaceName.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toUpperCase();

// Menu icons are fixed file paths in package.json, so the files themselves are
// rewritten to carry each window's Peacock color.
function writeIfChanged(file: string, content: string): void {
  try {
    if (fs.readFileSync(file, 'utf8') === content) { return; }
  } catch { /* missing file: write it */ }
  try {
    fs.writeFileSync(file, content);
  } catch (err) {
    console.error('Switch It Easy: could not write icon', file, err);
  }
}

export class EditorTitleManager {
  private disposables: vscode.Disposable[] = [];
  private windowData: WindowInfo[] = [];
  private warnedAboutPermission = false;
  private slotsDir: string;

  constructor(context: vscode.ExtensionContext) {
    this.slotsDir = path.join(context.extensionPath, 'media', 'slots');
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
      const peacock = windows[i]?.color;
      const color = peacock && /^#[0-9a-f]{3,8}$/i.test(peacock) ? peacock : SLOT_COLORS[i];
      const label = slotLabel(windows[i]?.workspaceName ?? '');
      writeIfChanged(path.join(this.slotsDir, `slot${i}.svg`), labelIcon(color, label, false));
      writeIfChanged(path.join(this.slotsDir, `slot${i}_cur.svg`), labelIcon(color, label, true));
    }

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
