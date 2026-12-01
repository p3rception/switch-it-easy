import Cocoa

// Usage:
//   switch_window list                     — list "pid\tindex\tcurrent\ttitle" per line,
//                                            current is 1 for the focused window of the active app
//   switch_window raise PID INDEX [TITLE]  — raise the window titled TITLE, else the one at INDEX

func axWindows(_ pid: Int32) -> [AXUIElement] {
    var windowsRef: CFTypeRef?
    AXUIElementCopyAttributeValue(AXUIElementCreateApplication(pid), kAXWindowsAttribute as CFString, &windowsRef)
    return windowsRef as? [AXUIElement] ?? []
}

func axTitle(_ window: AXUIElement) -> String? {
    var titleRef: CFTypeRef?
    AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &titleRef)
    return titleRef as? String
}

let editorBundleIds: Set<String> = [
    "com.microsoft.VSCode",
    "com.microsoft.VSCodeInsiders",
    "com.vscodium",
    "com.todesktop.230313mzl4w4u92", // Cursor
    "com.exafunction.windsurf",
]

func listWindows() {
    let apps = NSWorkspace.shared.runningApplications
    for app in apps {
        if editorBundleIds.contains(app.bundleIdentifier ?? "") {
            let pid = app.processIdentifier
            var focusedRef: CFTypeRef?
            AXUIElementCopyAttributeValue(AXUIElementCreateApplication(pid), kAXFocusedWindowAttribute as CFString, &focusedRef)
            for (i, window) in axWindows(pid).enumerated() {
                if let title = axTitle(window), !title.isEmpty {
                    let current = app.isActive && focusedRef != nil && CFEqual(window, focusedRef) ? 1 : 0
                    print("\(pid)\t\(i)\t\(current)\t\(title)")
                }
            }
        }
    }
}

// The window list is in front-to-back order, so an index saved at list time goes stale
// as soon as another window comes to the front. The title is looked up again here.
func raiseWindow(pid: Int32, index: Int, title: String?) {
    let windows = axWindows(pid)
    // ponytail: first exact title match wins; two windows with identical titles can raise the wrong one
    let target = windows.first { title != nil && axTitle($0) == title }
        ?? (index < windows.count ? windows[index] : nil)
    if let target {
        AXUIElementPerformAction(target, kAXRaiseAction as CFString)
    }
    if let app = NSRunningApplication(processIdentifier: pid) {
        app.activate()
    }
}

let args = CommandLine.arguments
if args.count >= 2 && args[1] == "list" {
    // Without the permission AX returns no windows, which looks the same as having none open.
    guard AXIsProcessTrusted() else {
        fputs("Accessibility permission missing\n", stderr)
        exit(2)
    }
    listWindows()
} else if args.count >= 4 && args[1] == "raise",
          let pid = Int32(args[2]),
          let idx = Int(args[3]) {
    raiseWindow(pid: pid, index: idx, title: args.count >= 5 ? args[4] : nil)
} else {
    fputs("Usage: switch_window list | switch_window raise PID INDEX [TITLE]\n", stderr)
    exit(1)
}
