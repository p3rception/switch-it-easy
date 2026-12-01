import { execFile } from 'child_process';
import * as path from 'path';
import { WindowInfo } from './types';

let binaryPath: string | undefined;

export function initDiscovery(extensionPath: string): void {
  binaryPath = path.join(extensionPath, 'bin', 'switch_window');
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
          let workspaceName = (parts[parts.length - 1] || '').trim();
          workspaceName = workspaceName.replace(/\s*\(Workspace\)\s*$/, '').trim();
          return { title, workspaceName, isCurrent, pid, windowIndex };
        })
        .filter(w => w.workspaceName.length > 0)
        .sort((a, b) => a.workspaceName.localeCompare(b.workspaceName, undefined, { sensitivity: 'base' }));

      resolve(windows);
    });
  });
}
