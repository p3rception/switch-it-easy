import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { WindowInfo } from './types';

let binaryPath: string | undefined;
let colorRegistryPath: string | undefined;

export function initDiscovery(extensionPath: string, globalStoragePath: string): void {
  binaryPath = path.join(extensionPath, 'bin', 'switch_window');
  fs.mkdirSync(globalStoragePath, { recursive: true });
  colorRegistryPath = path.join(globalStoragePath, 'colors.json');
}

// Window titles and vscode.workspace.name end in "name", "name (Workspace)"
// or "name (Workspace) [SSH: host]"; all three map to "name".
export function normalizeWorkspaceName(name: string): string {
  return name.replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\(Workspace\)\s*$/, '').trim();
}

function readColorRegistry(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(colorRegistryPath!, 'utf8'));
  } catch {
    return {};
  }
}

// A window can only read its own Peacock setting, so each window records
// its color in a registry file shared by all windows.
export function publishOwnColor(): void {
  if (!colorRegistryPath || !vscode.workspace.name) { return; }
  const name = normalizeWorkspaceName(vscode.workspace.name);
  const peacock = vscode.workspace.getConfiguration('peacock');
  const setting = peacock.get<string>('color') || (vscode.env.remoteName ? peacock.get<string>('remoteColor') : '') || '';
  const color = /^#[0-9a-f]{3,8}$/i.test(setting) ? setting : '';

  const colors = readColorRegistry();
  if ((colors[name] ?? '') === color) { return; }
  if (color) { colors[name] = color; } else { delete colors[name]; }
  // ponytail: read-modify-write without a lock. Windows restored at the same moment can drop
  // each other's entry; each window rewrites its own on its next focused refresh.
  try {
    const tmp = `${colorRegistryPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(colors, null, 2));
    fs.renameSync(tmp, colorRegistryPath);
  } catch (err) {
    console.error('Switch It Easy: could not write color registry', err);
  }
}

export function discoverWindows(): Promise<WindowInfo[]> {
  return new Promise((resolve, reject) => {
    if (!binaryPath) {
      reject(new Error('Binary not initialized'));
      return;
    }

    execFile(binaryPath, ['list'], { timeout: 3000 }, (error, stdout) => {
      if (error) {
        reject(error);
        return;
      }

      const colors = readColorRegistry();
      const lines = stdout.trim().split('\n').filter(l => l.length > 0);

      const windows: WindowInfo[] = lines
        .map(line => {
          const parts = line.split('\t');
          if (parts.length < 4) { return null; }
          const pid = parseInt(parts[0], 10);
          const windowIndex = parseInt(parts[1], 10);
          const isCurrent = parts[2] === '1';
          const title = parts.slice(3).join('\t');
          return { pid, windowIndex, isCurrent, title };
        })
        .filter((e): e is { pid: number; windowIndex: number; isCurrent: boolean; title: string } => e !== null && e.title.includes('\u2014'))
        .map(({ pid, windowIndex, isCurrent, title }) => {
          const parts = title.split('\u2014');
          const workspaceName = normalizeWorkspaceName(parts[parts.length - 1] || '');
          return { title, workspaceName, isCurrent, pid, windowIndex, color: colors[workspaceName] };
        })
        .filter(w => w.workspaceName.length > 0)
        .sort((a, b) => a.workspaceName.localeCompare(b.workspaceName, undefined, { sensitivity: 'base' }));

      resolve(windows);
    });
  });
}
