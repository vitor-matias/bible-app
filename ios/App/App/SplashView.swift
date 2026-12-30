import UIKit

/// The splash: the launch screen's own picture, kept over the window until the
/// web app says the page is ready (NativeShellService).
enum SplashView {
    private static weak var current: UIView?
    private static var leaving = false
    private static var gone: [() -> Void] = []

    /// Over everything in the window, the bars too: they come before the text.
    static func show(in window: UIWindow) {
        guard let splash = UIStoryboard(name: "LaunchScreen", bundle: nil)
            .instantiateInitialViewController()?.view else { return }
        splash.accessibilityElementsHidden = true
        splash.frame = window.bounds
        window.addSubview(splash)
        current = splash
        leaving = false
    }

    static func hide() {
        guard let splash = current, !leaving else { return }
        leaving = true
        UIView.animate(withDuration: 0.2, animations: { splash.alpha = 0 }, completion: { _ in
            splash.removeFromSuperview()
            if current === splash { current = nil }
            let waiting = gone
            gone = []
            waiting.forEach { $0() }
        })
    }

    /// For what would open over it, such as a sheet.
    static func whenGone(_ action: @escaping () -> Void) {
        if current == nil { action() } else { gone.append(action) }
    }
}
