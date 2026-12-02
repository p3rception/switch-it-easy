import * as vscode from 'vscode';
import { EditorTitleManager, MAX_LABEL_LENGTH, slotLabel } from './editorTitleManager';
import { initSwitcher } from './windowSwitcher';
import { initDiscovery, normalizeWorkspaceName, publishOwnWindow } from './windowDiscovery';

export function activate(context: vscode.ExtensionContext) {
  initSwitcher(context.extensionPath);
  initDiscovery(context.extensionPath, context.globalStorageUri.fsPath);
  const editorTitle = new EditorTitleManager(context);

  const refreshAll = () => {
    publishOwnWindow();
    editorTitle.refresh();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('switchItEasy.refresh', refreshAll),
    vscode.commands.registerCommand('switchItEasy.setLabel', setLabelForThisWindow),
    vscode.commands.registerCommand('switchItEasy.setHoverName', setHoverNameForThisWindow)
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
      if (e.affectsConfiguration('peacock') || e.affectsConfiguration('switchItEasy')) {
        refreshAll();
      }
    })
  );

  context.subscriptions.push(editorTitle);
  refreshAll();
}

// Edits this window's entry in a user-level {workspace name: text} setting.
async function editWindowSetting(
  key: 'labels' | 'hoverNames',
  options: { what: string; placeHolder: string; prompt: string; maxLength?: number },
): Promise<string | undefined> {
  if (!vscode.workspace.name) {
    vscode.window.showInformationMessage(`Open a folder or workspace to set its ${options.what}.`);
    return undefined;
  }
  const name = normalizeWorkspaceName(vscode.workspace.name);
  const config = vscode.workspace.getConfiguration('switchItEasy');
  const values = { ...config.get<Record<string, string>>(key, {}) };
  const { maxLength } = options;
  const input = await vscode.window.showInputBox({
    title: `${options.what[0].toUpperCase()}${options.what.slice(1)} for ${name}`,
    value: values[name] ?? '',
    placeHolder: options.placeHolder,
    prompt: options.prompt,
    validateInput: (value) => maxLength && Array.from(value.trim()).length > maxLength ? `Use at most ${maxLength} characters` : undefined,
  });
  if (input === undefined) { return undefined; }
  if (input.trim()) { values[name] = input.trim(); } else { delete values[name]; }
  await config.update(key, values, vscode.ConfigurationTarget.Global);
  return input;
}

async function setLabelForThisWindow(): Promise<void> {
  const name = normalizeWorkspaceName(vscode.workspace.name ?? '');
  await editWindowSetting('labels', {
    what: 'title bar label',
    placeHolder: slotLabel(name),
    prompt: `Up to ${MAX_LABEL_LENGTH} characters. Leave empty to use the automatic label.`,
    maxLength: MAX_LABEL_LENGTH,
  });
}

async function setHoverNameForThisWindow(): Promise<void> {
  const name = normalizeWorkspaceName(vscode.workspace.name ?? '');
  const input = await editWindowSetting('hoverNames', {
    what: 'hover name',
    placeHolder: name,
    prompt: 'Shown when hovering this window\'s title bar icon. Leave empty to show the workspace name.',
  });
  if (input === undefined) { return; }
  const reload = 'Reload Window';
  const choice = await vscode.window.showInformationMessage('Hover names update after a window reload. Reload other windows the same way.', reload);
  if (choice === reload) {
    vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

export function deactivate() {}
