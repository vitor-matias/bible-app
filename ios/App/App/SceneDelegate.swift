import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let window = UIWindow(windowScene: windowScene)
        self.window = window
        // Monochrome: checkmarks, the caret and sheet buttons in the text colour.
        window.tintColor = .label
        // The splash first, on its own: making the web view holds the main
        // thread, but a scene already on screen plays on without it.
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        SplashView.show(in: window)
        CATransaction.flush()
        DispatchQueue.main.async { self.showApp(in: window, scene, session, connectionOptions) }
    }

    private func showApp(in window: UIWindow, _ scene: UIScene, _ session: UISceneSession,
                         _ connectionOptions: UIScene.ConnectionOptions) {
        // Hosts the web app under native bars (ChromeViewController.swift).
        let chrome = ChromeNavigationController(rootViewController: ChromeViewController())
        chrome.setNavigationBarHidden(true, animated: false)
        chrome.setToolbarHidden(true, animated: false)
        window.rootViewController = chrome
        SplashView.keepInFront()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
