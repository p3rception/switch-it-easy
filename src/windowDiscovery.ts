import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { SlotInfo, WindowInfo } from './types';

export const MAX_SLOTS = 10;

let binaryPath: string | undefined;
let registryPath: string | undefined;

export function initDiscovery(extensionPath: string, globalStoragePath: string): void {
  binaryPath = path.join(extensionPath, 'bin', 'switch_window');
  fs.mkdirSync(globalStoragePath, { recursive: true });
  registryPath = path.join(globalStoragePath, 'colors.json');
}

// Window titles and vscode.workspace.name end in "name", "name (Workspace)"
// or "name (Workspace) [SSH: host]"; all three map to "name".
export function normalizeWorkspaceName(name: string): string {
  return name.replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\(Workspace\)\s*$/, '').trim();
}

// What each window records about itself so the others can show and reach it.
interface RegistryEntry {
  color?: string;
  uri?: string;            // folder or .code-workspace URI, used to focus the window from another desktop
  workspaceFile?: boolean;
  pid?: number;            // extension host PID; the entry is stale once it exits
  slot?: number;           // title bar position, kept after the window closes so icons never move
  seen?: number;           // day the window was last listed, to free the least recently used slot
}

function readRegistry(): Record<string, RegistryEntry> {
  try {
    const raw: Record<string, unknown> = JSON.parse(fs.readFileSync(registryPath!, 'utf8'));
    // Older registries stored a plain color string per window.
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? { color: v } : v as RegistryEntry]));
  } catch {
    return {};
  }
}

function writeRegistry(registry: Record<string, RegistryEntry>): void {
  // ponytail: read-modify-write without a lock. Windows restored at the same moment can drop
  // each other's entry; each window rewrites its own on its next focused refresh.
  try {
    const tmp = `${registryPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(registry, null, 2));
    fs.renameSync(tmp, registryPath!);
  } catch (err) {
    console.error('Switch It Easy: could not write window registry', err);
  }
}

// Gives each listed window a slot that it keeps for good, so opening a window never moves
// the others. Hover titles are fixed when a window loads, and moving slots made them stale.
// With all slots taken, the window seen least recently and not listed now gives up its slot.
export function assignSlots(registry: Record<string, RegistryEntry>, names: string[], today: number): boolean {
  let changed = false;
  for (const name of [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))) {
    const entry = registry[name] ??= {};
    if (entry.seen !== today) { entry.seen = today; changed = true; }
    if (entry.slot !== undefined) { continue; }
    const owners = Object.entries(registry).filter(([, e]) => e.slot !== undefined);
    const taken = new Set(owners.map(([, e]) => e.slot));
    let slot = [...Array(MAX_SLOTS).keys()].find(k => !taken.has(k));
    if (slot === undefined) {
      const victim = owners
        .filter(([n]) => !names.includes(n))
        .sort(([, a], [, b]) => (a.seen ?? 0) - (b.seen ?? 0))[0]?.[1];
      if (!victim) { continue; }
      slot = victim.slot;
      delete victim.slot;
    }
    entry.slot = slot;
    changed = true;
  }
  return changed;
}

function isAlive(pid?: number): boolean {
  if (!pid) { return false; }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err.code === 'EPERM';
  }
}

// A window can only read its own Peacock setting and location, so each window
// records them in a registry file shared by all windows.
export function publishOwnWindow(): void {
  if (!registryPath || !vscode.workspace.name) { return; }
  const name = normalizeWorkspaceName(vscode.workspace.name);
  const peacock = vscode.workspace.getConfiguration('peacock');
  const setting = peacock.get<string>('color') || (vscode.env.remoteName ? peacock.get<string>('remoteColor') : '') || '';
  const color = /^#[0-9a-f]{3,8}$/i.test(setting) ? setting : undefined;
  const target = vscode.workspace.workspaceFile ?? vscode.workspace.workspaceFolders?.[0]?.uri;
  // Untitled workspaces have no file VS Code could open again.
  const uri = target && target.scheme !== 'untitled' ? target.toString() : undefined;

  const registry = readRegistry();
  const entry: RegistryEntry = { ...registry[name], color, uri, workspaceFile: vscode.workspace.workspaceFile ? true : undefined, pid: process.pid };
  let changed = JSON.stringify(registry[name]) !== JSON.stringify(entry);
  for (const [key, value] of Object.entries(registry)) {
    if (key === name || isAlive(value.pid)) { continue; }
    // Closed windows keep their slot. Their PID goes, because the OS can reuse it.
    if (value.slot === undefined) {
      delete registry[key];
      changed = true;
    } else if (value.pid !== undefined) {
      delete value.pid;
      changed = true;
    }
  }
  if (!changed) { return; }
  registry[name] = entry;
  writeRegistry(registry);
}

export function discoverWindows(): Promise<SlotInfo[]> {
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

      const registry = readRegistry();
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
          return { title, workspaceName, isCurrent, pid, windowIndex, color: registry[workspaceName]?.color } as WindowInfo;
        })
        .filter(w => w.workspaceName.length > 0);

      // Accessibility only lists windows on the current desktop; the rest come from the registry.
      const listed = new Set(windows.map(w => w.workspaceName));
      for (const [workspaceName, entry] of Object.entries(registry)) {
        if (!listed.has(workspaceName) && entry.uri && isAlive(entry.pid)) {
          windows.push({ title: '', workspaceName, isCurrent: false, color: entry.color, uri: entry.uri, workspaceFile: entry.workspaceFile });
        }
      }

      if (assignSlots(registry, windows.map(w => w.workspaceName), Math.floor(Date.now() / 86_400_000))) {
        writeRegistry(registry);
      }
      const slots: SlotInfo[] = Array.from({ length: MAX_SLOTS }, () => ({ name: '' }));
      for (const [name, entry] of Object.entries(registry)) {
        if (entry.slot !== undefined) { slots[entry.slot] = { name, color: entry.color }; }
      }
      for (const w of windows) {
        const slot = registry[w.workspaceName].slot;
        if (slot !== undefined) { slots[slot].window ??= w; }
      }
      resolve(slots);
    });
  });
}
