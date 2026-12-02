import * as vscode from 'vscode';
import { EditorTitleManager, MAX_LABEL_LENGTH, slotLabel } from './editorTitleManager';
import { initSwitcher } from './windowSwitcher';
import { initDiscovery, normalizeWorkspaceName, publishOwnColor } from './windowDiscovery';

export function activate(context: vscode.ExtensionContext) {
  initSwitcher(context.extensionPath);
  initDiscovery(context.extensionPath, context.globalStorageUri.fsPath);
  const editorTitle = new EditorTitleManager(context);

  const refreshAll = () => {
    publishOwnColor();
    editorTitle.refresh();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('switchItEasy.refresh', refreshAll),
    vscode.commands.registerCommand('switchItEasy.setLabel', setLabelForThisWindow)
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
      if (e.affectsConfiguration('peacock') || e.affectsConfiguration('switchItEasy.labels')) {
        refreshAll();
      }
    })
  );

  context.subscriptions.push(editorTitle);
  refreshAll();
}

async function setLabelForThisWindow(): Promise<void> {
  if (!vscode.workspace.name) {
    vscode.window.showInformationMessage('Open a folder or workspace to give its window a label.');
    return;
  }
  const name = normalizeWorkspaceName(vscode.workspace.name);
  const config = vscode.workspace.getConfiguration('switchItEasy');
  const labels = { ...config.get<Record<string, string>>('labels', {}) };
  const input = await vscode.window.showInputBox({
    title: `Title bar label for ${name}`,
    value: labels[name] ?? '',
    placeHolder: slotLabel(name),
    prompt: `Up to ${MAX_LABEL_LENGTH} characters. Leave empty to use the automatic label.`,
    validateInput: (value) => Array.from(value.trim()).length > MAX_LABEL_LENGTH ? `Use at most ${MAX_LABEL_LENGTH} characters` : undefined,
  });
  if (input === undefined) { return; }
  if (input.trim()) { labels[name] = input.trim(); } else { delete labels[name]; }
  await config.update('labels', labels, vscode.ConfigurationTarget.Global);
}

export function deactivate() {}
