import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { discoverWindows, MAX_SLOTS } from './windowDiscovery';
import { switchToWindow } from './windowSwitcher';
import { SlotInfo, WindowInfo } from './types';

// Fallback for windows without a Peacock color; same as the shipped slot SVGs.
const SLOT_COLORS = ['#E06C75', '#E5C07B', '#61AFEF', '#98C379', '#C678DD', '#56B6C2', '#D19A66', '#BE5046', '#528BFF', '#ABB2BF'];

// SF Pro Bold advance widths in em (ASCII and Greek capitals); other characters count as 1em.
const CHAR_EM: Record<string, number> = { "!": 0.32, "\"": 0.46, "#": 0.64, "$": 0.65, "%": 0.89, "&": 0.7, "'": 0.27, "(": 0.38, ")": 0.38, "*": 0.45, "+": 0.65, ",": 0.24, "-": 0.44, ".": 0.24, "/": 0.3, "0": 0.66, "1": 0.48, "2": 0.6, "3": 0.63, "4": 0.65, "5": 0.62, "6": 0.65, "7": 0.57, "8": 0.65, "9": 0.65, ":": 0.24, ";": 0.24, "<": 0.65, "=": 0.65, ">": 0.65, "?": 0.53, "@": 0.89, "A": 0.69, "B": 0.64, "C": 0.71, "D": 0.7, "E": 0.57, "F": 0.55, "G": 0.73, "H": 0.73, "I": 0.26, "J": 0.56, "K": 0.65, "L": 0.54, "M": 0.86, "N": 0.71, "O": 0.75, "P": 0.62, "Q": 0.75, "R": 0.64, "S": 0.63, "T": 0.6, "U": 0.71, "V": 0.68, "W": 0.97, "X": 0.69, "Y": 0.67, "Z": 0.63, "[": 0.38, "\\": 0.3, "]": 0.38, "^": 0.65, "_": 0.58, "`": 0.5, "a": 0.55, "b": 0.6, "c": 0.54, "d": 0.6, "e": 0.56, "f": 0.36, "g": 0.59, "h": 0.58, "i": 0.24, "j": 0.24, "k": 0.54, "l": 0.24, "m": 0.86, "n": 0.58, "o": 0.57, "p": 0.59, "q": 0.59, "r": 0.36, "s": 0.51, "t": 0.36, "u": 0.58, "v": 0.53, "w": 0.79, "x": 0.53, "y": 0.54, "z": 0.51, "{": 0.38, "|": 0.24, "}": 0.38, "~": 0.65, "Α": 0.69, "Β": 0.64, "Γ": 0.54, "Δ": 0.68, "Ε": 0.57, "Ζ": 0.63, "Η": 0.73, "Θ": 0.76, "Ι": 0.26, "Κ": 0.65, "Λ": 0.68, "Μ": 0.86, "Ν": 0.71, "Ξ": 0.63, "Ο": 0.75, "Π": 0.73, "Ρ": 0.62, "Σ": 0.62, "Τ": 0.6, "Υ": 0.67, "Φ": 0.87, "Χ": 0.69, "Ψ": 0.82, "Ω": 0.76 };

// Largest size that leaves room for the current-window bar under the label.
const FONT_SIZE = 12;
const MAX_LABEL_WIDTH = 15.4;

// Horizontal scale that fits the label into the 16px icon at FONT_SIZE; 1 when it already fits.
export function labelScale(label: string): number {
  const em = Array.from(label).reduce((sum, ch) => sum + (CHAR_EM[ch] ?? 1), 0);
  return em ? Math.min(1, Math.floor(MAX_LABEL_WIDTH / (em * FONT_SIZE) * 1000) / 1000) : 1;
}

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const FONT = 'font-family="-apple-system, Helvetica Neue, Helvetica, sans-serif" font-weight="700" text-anchor="middle" dominant-baseline="central"';

const labelIcon = (color: string, label: string, current: boolean) => `<svg width="16" height="16" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
  <text transform="translate(8 7.2) scale(${labelScale(label)} 1)" ${FONT} font-size="${FONT_SIZE}" fill="${color}">${escapeXml(label)}</text>${current ? `
  <rect x="1" y="14.3" width="14" height="1.7" rx="0.85" fill="${color}"/>` : ''}
</svg>
`;

export const MAX_LABEL_LENGTH = 3;

export const slotLabel = (workspaceName: string) =>
  workspaceName.replace(/[^\p{L}\p{N}]/gu, '').slice(0, MAX_LABEL_LENGTH).toUpperCase();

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
  private windowData: (WindowInfo | undefined)[] = [];
  private warnedAboutPermission = false;
  private slotsDir: string;
  private manifestPath: string | undefined;

  constructor(context: vscode.ExtensionContext) {
    this.slotsDir = path.join(context.extensionPath, 'media', 'slots');
    // When run from source, extensionPath is the repo; leave its package.json alone.
    this.manifestPath = context.extensionMode === vscode.ExtensionMode.Production
      ? path.join(context.extensionPath, 'package.json')
      : undefined;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const idx = i;
      const handler = () => {
        const win = this.windowData[idx];
        if (win) {
          switchToWindow(win).catch((err: any) => {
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
    let slots: SlotInfo[];
    try {
      slots = await discoverWindows();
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
      slots = [];
    }

    this.windowData = slots.map(s => s.window);
    const config = vscode.workspace.getConfiguration('switchItEasy');
    const customLabels = config.get<Record<string, unknown>>('labels', {});
    const hoverNames = config.get<Record<string, unknown>>('hoverNames', {});
    const hoverTitles: string[] = [];

    for (let i = 0; i < MAX_SLOTS; i++) {
      const peacock = slots[i]?.color;
      const color = peacock && /^#[0-9a-f]{3,8}$/i.test(peacock) ? peacock : SLOT_COLORS[i];
      const name = slots[i]?.name ?? '';
      const custom = customLabels[name];
      const label = typeof custom === 'string' && custom.trim()
        ? Array.from(custom.trim()).slice(0, MAX_LABEL_LENGTH).join('')
        : slotLabel(name);
      writeIfChanged(path.join(this.slotsDir, `slot${i}.svg`), labelIcon(color, label, false));
      writeIfChanged(path.join(this.slotsDir, `slot${i}_cur.svg`), labelIcon(color, label, true));
      const hover = hoverNames[name];
      hoverTitles.push(typeof hover === 'string' && hover.trim() ? hover.trim() : name || `Window ${i + 1}`);
    }
    this.writeHoverTitles(hoverTitles);

    for (let i = 0; i < MAX_SLOTS; i++) {
      const win = slots[i]?.window;
      const visible = !!win;
      const current = visible && win.isCurrent;
      vscode.commands.executeCommand('setContext', `switchItEasy.slot${i}visible`, visible);
      vscode.commands.executeCommand('setContext', `switchItEasy.slot${i}current`, current);
    }
  }

  // Hover text is the command title from package.json, which VS Code reads only when a
  // window loads. Rewriting the installed manifest makes new titles show after a reload.
  // Slots keep their workspace, so a title stays right unless its slot gets a new owner.
  private writeHoverTitles(titles: string[]): void {
    if (!this.manifestPath) { return; }
    try {
      const manifest = JSON.parse(fs.readFileSync(this.manifestPath, 'utf8'));
      let changed = false;
      for (const cmd of manifest.contributes.commands) {
        const m = /^switchItEasy\.slot(\d+)(cur)?$/.exec(cmd.command);
        if (m && titles[+m[1]] !== undefined && cmd.title !== titles[+m[1]]) {
          cmd.title = titles[+m[1]];
          changed = true;
        }
      }
      if (!changed) { return; }
      const tmp = `${this.manifestPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2) + '\n');
      fs.renameSync(tmp, this.manifestPath);
    } catch (err) {
      console.error('Switch It Easy: could not update hover titles', err);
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
