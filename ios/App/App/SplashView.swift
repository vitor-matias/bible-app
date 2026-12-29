import UIKit

/// The splash: the app icon's book, then an episode of the Bible, another each
/// launch. It opens on the picture of LaunchScreen.storyboard, so the two join
/// unseen, and stays until the web app says the page is ready
/// (NativeShellService). The scenes are native-splash/scenes/*.json, written by
/// scripts/build-splash-scenes.mjs.
final class SplashView: UIView {
    /// The middle of a drawing.
    private static let middle = CGPoint(x: 90, y: 195)
    private static weak var current: SplashView?

    private let stage = CALayer()
    private var shapes: [CALayer] = []
    private let isDark: Bool
    /// When the scene comes in: the book is seen for 0.75 s once the system has
    /// zoomed the app open, which takes 0.4 s.
    private let start = CACurrentMediaTime() + 0.4 + 0.75
    /// For how long the scene is seen at least.
    private var seen = 2.5
    private let moves = !UIAccessibility.isReduceMotionEnabled
    private var leaving = false
    private var gone: [() -> Void] = []

    /// Over everything in the window, the bars too: they come before the text.
    static func show(in window: UIWindow) {
        let isFirst = SplashScene.isFirstStart()
        guard let scene = isFirst ? SplashScene.still() : SplashScene.random() else { return }
        let splash = SplashView(scene, isDark: window.traitCollection.userInterfaceStyle == .dark)
        if isFirst { splash.seen = 0 }
        splash.frame = window.bounds
        splash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(splash)
        current = splash
    }

    /// Over the root view the window has been given since.
    static func keepInFront() {
        guard let splash = current else { return }
        splash.superview?.bringSubviewToFront(splash)
    }

    /// Once the scene has been seen for long enough.
    static func hide() {
        guard let splash = current, !splash.leaving else { return }
        splash.leaving = true
        let left = max(0, splash.start + splash.seen - CACurrentMediaTime())
        DispatchQueue.main.asyncAfter(deadline: .now() + left) {
            UIView.animate(withDuration: 0.2, animations: { splash.alpha = 0 },
                           completion: { _ in
                splash.removeFromSuperview()
                if current === splash { current = nil }
                splash.gone.forEach { $0() }
            })
        }
    }

    /// For what would open over it: a sheet would cut the scene short.
    static func whenGone(_ action: @escaping () -> Void) {
        guard let splash = current else { return action() }
        splash.gone.append(action)
    }

    init(_ scene: SplashScene, isDark: Bool) {
        self.isDark = isDark
        super.init(frame: .zero)
        backgroundColor = UIColor(named: "SplashSky")
        clipsToBounds = true
        accessibilityElementsHidden = true
        stage.anchorPoint = .zero
        layer.addSublayer(stage)
        scene.k.forEach { add($0, to: stage) }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// Points per unit of a drawing: every screen shows its safe area, 180 by 300,
    /// unless it is so long that the whole drawing, 660 by 450, would not fill it.
    static func scale(for size: CGSize) -> CGFloat {
        max(min(size.width / 180, size.height / 300), size.width / 660, size.height / 450)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let scale = Self.scale(for: bounds.size)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        stage.setAffineTransform(CGAffineTransform(translationX: bounds.midX, y: bounds.midY)
            .scaledBy(x: scale, y: scale).translatedBy(x: -Self.middle.x, y: -Self.middle.y))
        // Drawn at the size they are shown.
        for shape in shapes { shape.contentsScale = scale * traitCollection.displayScale }
        CATransaction.commit()
    }

    private func add(_ node: SplashScene.Node, to parent: CALayer) {
        guard let children = node.k else { return addShape(node, to: parent) }
        let group = CALayer()
        group.anchorPoint = .zero
        if let m = node.m {
            group.setAffineTransform(CGAffineTransform(a: m[0], b: m[1], c: m[2], d: m[3], tx: m[4], ty: m[5]))
        }
        group.opacity = Float(node.o ?? 1)
        parent.addSublayer(group)
        var inner = group
        if let from = node.e, let time = node.t {
            inner = pivot(node.v, in: inner)
            for (key, value) in from { enter(inner, key, from: value, time) }
        }
        if moves, let loop = node.l {
            inner = pivot(node.v, in: inner)
            repeatForever(inner, loop)
        }
        children.forEach { add($0, to: inner) }
    }

    /// A layer that turns and grows about a point of its parent's.
    private func pivot(_ point: [CGFloat]?, in parent: CALayer) -> CALayer {
        let layer = CALayer()
        let origin = CGPoint(x: point?[0] ?? 0, y: point?[1] ?? 0)
        layer.bounds.origin = origin
        layer.position = origin
        parent.addSublayer(layer)
        return layer
    }

    private static let paths = [
        "x": "transform.translation.x", "y": "transform.translation.y", "r": "transform.rotation.z",
        "s": "transform.scale", "sx": "transform.scale.x", "sy": "transform.scale.y", "o": "opacity",
    ]

    private static func amount(_ key: String, _ value: CGFloat) -> CGFloat {
        key == "r" ? value * .pi / 180 : value
    }

    private func enter(_ layer: CALayer, _ key: String, from value: CGFloat, _ time: [Double]) {
        guard let path = Self.paths[key] else { return }
        let animation = CABasicAnimation(keyPath: path)
        animation.fromValue = Self.amount(key, value)
        animation.toValue = key == "o" || key.hasPrefix("s") ? 1 : 0
        begin(animation, time, on: layer)
    }

    private func begin(_ animation: CABasicAnimation, _ time: [Double], on layer: CALayer) {
        // With reduced motion the finished scene replaces the book at once.
        animation.beginTime = start + (moves ? time[0] : 0)
        animation.duration = moves ? time[1] : 0.01
        animation.fillMode = .backwards
        animation.timingFunction = CAMediaTimingFunction(name: .easeOut)
        layer.add(animation, forKey: animation.keyPath)
    }

    private func repeatForever(_ layer: CALayer, _ loop: SplashScene.Loop) {
        guard let path = Self.paths[loop.p] else { return }
        let animation = CABasicAnimation(keyPath: path)
        animation.fromValue = Self.amount(loop.p, loop.a)
        animation.toValue = Self.amount(loop.p, loop.b)
        animation.duration = loop.d
        animation.autoreverses = true
        animation.repeatCount = .infinity
        animation.timeOffset = loop.h
        animation.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        layer.add(animation, forKey: "loop")
    }

    private func addShape(_ node: SplashScene.Node, to parent: CALayer) {
        let shape = CAShapeLayer()
        let path = SplashScene.path(node.d ?? "")
        shape.path = path
        shape.opacity = Float(node.o ?? 1)
        shape.fillColor = nil
        shapes.append(shape)
        if let fill = node.f {
            if let ends = fill.g {
                parent.addSublayer(gradient(fill, ends, path))
            } else {
                shape.fillColor = color(fill.c, 0)
            }
        }
        if let stroke = node.s {
            shape.strokeColor = color(stroke.c, 0)
            shape.lineWidth = node.w ?? 1
            shape.lineCap = node.c == nil ? .butt : .round
            shape.lineJoin = node.j == nil ? .miter : .round
            if let time = node.t {
                let draw = CABasicAnimation(keyPath: "strokeEnd")
                draw.fromValue = 0
                draw.toValue = 1
                begin(draw, time, on: shape)
            }
        }
        parent.addSublayer(shape)

        func gradient(_ paint: SplashScene.Paint, _ ends: [CGFloat], _ path: CGPath) -> CALayer {
            let box = path.boundingBoxOfPath
            let layer = CAGradientLayer()
            layer.frame = box
            layer.opacity = Float(node.o ?? 1)
            layer.colors = [color(paint.c, 0), color(paint.c, 1)]
            let unit = { (x: CGFloat, y: CGFloat) in
                CGPoint(x: (x - box.minX) / box.width, y: (y - box.minY) / box.height)
            }
            layer.startPoint = unit(ends[0], ends[1])
            if ends.count == 3 {
                layer.type = .radial
                layer.endPoint = unit(ends[0] + ends[2], ends[1] + ends[2])
            } else {
                layer.endPoint = unit(ends[2], ends[3])
            }
            let mask = CAShapeLayer()
            mask.path = path
            mask.setAffineTransform(CGAffineTransform(translationX: -box.minX, y: -box.minY))
            layer.mask = mask
            shapes += [layer, mask]
            return layer
        }
    }

    /// The light or dark colour of a paint's stop.
    private func color(_ values: [Int32], _ stop: Int) -> CGColor {
        let argb = UInt32(bitPattern: values[stop * 2 + (isDark ? 1 : 0)])
        let part = { (shift: UInt32) in CGFloat((argb >> shift) & 0xFF) / 255 }
        return UIColor(red: part(16), green: part(8), blue: part(0), alpha: part(24)).cgColor
    }
}

/// A drawing as scripts/build-splash-scenes.mjs writes it.
struct SplashScene: Decodable {
    struct Paint: Decodable {
        /// Light and dark ARGB, for each stop.
        let c: [Int32]
        /// A line's two ends, or a circle's middle and radius.
        let g: [CGFloat]?
    }

    struct Loop: Decodable {
        let p: String
        let a, b: CGFloat
        let d, h: Double
    }

    /// A group (it has children) or a shape.
    struct Node: Decodable {
        let k: [Node]?
        let m: [CGFloat]?
        let o: CGFloat?
        /// The point a group turns and grows about.
        let v: [CGFloat]?
        /// Where a group comes from.
        let e: [String: CGFloat]?
        /// When it starts, or a line starts to draw itself, and for how long.
        let t: [Double]?
        let l: Loop?
        let d: String?
        let f, s: Paint?
        let w: CGFloat?
        let c, j: Int?
    }

    let k: [Node]

    static var files: [URL] {
        Bundle.main.urls(forResourcesWithExtension: "json", subdirectory: "native-splash/scenes") ?? []
    }

    /// The first start of all shows the opening picture alone; an episode comes with the next.
    static func isFirstStart(_ defaults: UserDefaults = .standard) -> Bool {
        if defaults.bool(forKey: "splashShown") || defaults.string(forKey: "splashScene") != nil { return false }
        defaults.set(true, forKey: "splashShown")
        return true
    }

    static func still() -> SplashScene? {
        Bundle.main.url(forResource: "still", withExtension: "json", subdirectory: "native-splash").flatMap(load)
    }

    /// `-splashScene natal` among the launch arguments picks one, for checking it.
    static func random() -> SplashScene? {
        let wanted = UserDefaults.standard.string(forKey: "splashScene")
        let name = { (file: URL) in file.deletingPathExtension().lastPathComponent }
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX")
        day.dateFormat = "yyyy-MM-dd"
        let season = inSeason(on: day.string(from: Date()))
        let likelier = files.filter { season.contains(name($0)) }
        let file = files.first { name($0) == wanted }
            ?? (Bool.random() ? likelier.randomElement() : nil) ?? files.randomElement()
        return file.flatMap(load)
    }

    /// The scenes of a day's season, which half the launches pick from.
    static func inSeason(on day: String) -> [String] {
        guard let file = Bundle.main.url(forResource: "seasons", withExtension: "json", subdirectory: "native-splash"),
              let seasons = try? JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [[Any]] else { return [] }
        return seasons.flatMap { season -> [String] in
            guard let first = season[0] as? String, let last = season[1] as? String,
                  first <= day, day <= last else { return [] }
            return season[2] as? [String] ?? []
        }
    }

    static func load(_ file: URL) -> SplashScene? {
        try? JSONDecoder().decode(SplashScene.self, from: Data(contentsOf: file))
    }

    /// Reads M, L, C and Z, all absolute.
    static func path(_ text: String) -> CGPath {
        let path = CGMutablePath()
        let scanner = Scanner(string: text)
        let point = { CGPoint(x: scanner.scanDouble() ?? 0, y: scanner.scanDouble() ?? 0) }
        while let command = scanner.scanCharacter() {
            switch command {
            case "M": path.move(to: point())
            case "L": path.addLine(to: point())
            case "C":
                let (first, second, end) = (point(), point(), point())
                path.addCurve(to: end, control1: first, control2: second)
            default: path.closeSubpath()
            }
        }
        return path
    }
}
