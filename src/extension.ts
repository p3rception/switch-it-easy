import * as vscode from 'vscode';
import { EditorTitleManager } from './editorTitleManager';
import { initSwitcher } from './windowSwitcher';
import { initDiscovery, publishOwnColor } from './windowDiscovery';

export function activate(context: vscode.ExtensionContext) {
  initSwitcher(context.extensionPath);
  initDiscovery(context.extensionPath, context.globalStorageUri.fsPath);
  const editorTitle = new EditorTitleManager(context);

  const refreshAll = () => {
    publishOwnColor();
    editorTitle.refresh();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('switchItEasy.refresh', refreshAll)
  );

  // Background windows skip polling: their icons are not visible and
  // onDidChangeWindowState refreshes them when they regain focus.
  const interval = setInterval(() => {
    if (vscode.window.state.focused) {
      refreshAll();
    }
  }, 5000);
  context.subscriptions.push({ dispose: () => clearInterval(interval) });

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((e) => {
      if (e.focused) {
        refreshAll();
      }
    })
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('peacock')) {
        refreshAll();
      }
    })
  );

  context.subscriptions.push(editorTitle);
  refreshAll();
}

export function deactivate() {}
