import UIKit
import Capacitor

/// Receives PDFs from the Files app, Mail and the share sheet. Each one is copied into this app's
/// own caches first, then handed to the web view as a file address.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var appeared: NSObjectProtocol?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        // Plugins start listening once the web view is on screen.
        let copies = connectionOptions.urlContexts.compactMap { Self.receive($0.url) }
        appeared = NotificationCenter.default.addObserver(forName: .capacitorViewDidAppear, object: nil, queue: .main) { [weak self] _ in
            guard let self, let token = self.appeared else { return }
            NotificationCenter.default.removeObserver(token)
            self.appeared = nil
            copies.forEach(Self.open)
            #if targetEnvironment(simulator)
            self.runSimulatorTest()
            #endif
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        let files = URLContexts.filter { $0.url.isFileURL }
        files.compactMap { Self.receive($0.url) }.forEach(Self.open)
        let others = URLContexts.subtracting(files)
        if !others.isEmpty { SceneDelegateProxy.shared.scene(scene, openURLContexts: others) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    /// Files opened in place belong to another app, so reading them needs permission for a moment.
    private static func receive(_ url: URL) -> URL? {
        guard url.isFileURL else { return nil }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let manager = FileManager.default
        let folder = manager.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("incoming/" + UUID().uuidString, isDirectory: true)
        let target = folder.appendingPathComponent(url.lastPathComponent)
        var problem: NSError?
        var copied = false
        // The coordinator also fetches files that are still in iCloud.
        NSFileCoordinator().coordinate(readingItemAt: url, options: .withoutChanges, error: &problem) { source in
            do {
                try manager.createDirectory(at: folder, withIntermediateDirectories: true)
                try manager.copyItem(at: source, to: target)
                copied = true
            } catch {
                NSLog("PDF Studio could not copy a received file: \(error.localizedDescription)")
            }
        }
        return copied ? target : nil
    }

    private static func open(_ url: URL) {
        NotificationCenter.default.post(name: .capacitorOpenURL, object: ["url": url as NSURL, "options": [String: Any]()] as [String: Any?])
    }

    #if targetEnvironment(simulator)
    /// Lets the build check the app: opens the file named in PDFSTUDIO_OPEN and runs the script in
    /// PDFSTUDIO_SCRIPT. This code is left out of apps built for a real iPhone.
    private func runSimulatorTest() {
        let environment = ProcessInfo.processInfo.environment
        if let path = environment["PDFSTUDIO_OPEN"], let copy = Self.receive(URL(fileURLWithPath: path)) {
            NSLog("PDF Studio test file received")
            Self.open(copy)
        }
        guard let path = environment["PDFSTUDIO_SCRIPT"], let script = try? String(contentsOfFile: path, encoding: .utf8) else { return }
        runWhenLoaded(script)
    }

    /// A script started before the page has loaded is thrown away with the empty page it ran in.
    private func runWhenLoaded(_ script: String) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self else { return }
            guard let webView = (self.window?.rootViewController as? CAPBridgeViewController)?.webView, webView.url != nil, !webView.isLoading else {
                self.runWhenLoaded(script)
                return
            }
            webView.evaluateJavaScript(script) { _, error in
                NSLog("PDF Studio test started: \(error.map { "\($0)" } ?? "ok")")
            }
        }
    }
    #endif
}
