import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        // Hosts the web app under native bars (ChromeViewController.swift).
        let chrome = ChromeNavigationController(rootViewController: ChromeViewController())
        chrome.setNavigationBarHidden(true, animated: false)
        chrome.setToolbarHidden(true, animated: false)
        window?.rootViewController = chrome
        // Monochrome: checkmarks, the caret and sheet buttons in the text colour.
        window?.tintColor = .label
        window?.makeKeyAndVisible()
        if let window { SplashView.show(in: window) }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
