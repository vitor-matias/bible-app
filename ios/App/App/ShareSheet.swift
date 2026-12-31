import UIKit
import Capacitor
import LinkPresentation

/// A passage to share, from the web app (header.component.ts).
struct ShareSheetState {
    /// Mail's subject.
    let subject: String
    let text: String
    let url: URL?
    /// Heads the link's preview, e.g. "Mateus 5 | Bíblia Sagrada".
    let linkTitle: String
    /// A picture (the +365 streak's), whose caption `text` carries the link.
    let image: UIImage?
    /// The same picture as a post (4:5) and as a chat's square; `image` is tall.
    let post: UIImage?
    let square: UIImage?

    init(_ call: CAPPluginCall) {
        subject = call.getString("title", "")
        text = call.getString("text", "")
        url = call.getString("url").flatMap(URL.init(string:))
        linkTitle = call.getString("linkTitle", subject)
        func picture(_ key: String) -> UIImage? {
            call.getString(key).flatMap { Data(base64Encoded: $0) }.flatMap(UIImage.init(data:))
        }
        image = picture("image")
        post = picture("post")
        square = picture("square")
    }

    var activityItems: [Any] {
        // No link item beside a picture: targets given both keep the link
        // and drop the text.
        if let image {
            let shaped: Any = post == nil && square == nil ? image : SizedPicture(story: image, post: post, square: square)
            return text.isEmpty ? [shaped] : [shaped, text]
        }
        // One item, the words and the link together: given them apart, WhatsApp and others kept
        // the link and dropped the words (owner).
        if let url { return [SharedLink(url: url, title: linkTitle, subject: subject, text: text)] }
        return text.isEmpty ? [] : [text]
    }
}

/// One picture in the shape the chosen app wants (owner: one button). WhatsApp
/// and Instagram take the tall one, for Status and Stories: neither says
/// which it will be.
final class SizedPicture: NSObject, UIActivityItemSource {
    let story: UIImage
    private let post: UIImage?
    private let square: UIImage?

    init(story: UIImage, post: UIImage?, square: UIImage?) {
        (self.story, self.post, self.square) = (story, post, square)
    }

    func picture(for activity: UIActivity.ActivityType?) -> UIImage {
        let name = activity?.rawValue.lowercased() ?? ""
        func has(_ parts: [String]) -> Bool { parts.contains { name.contains($0) } }
        if activity == .message || activity == .mail || has(["telegra", "messenger", "signal", "gmail"]) {
            return square ?? story
        }
        if activity == .postToFacebook || activity == .postToTwitter || has(["facebook", "twitter", "tweetie"]) {
            return post ?? story
        }
        return story
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any {
        story
    }

    func activityViewController(_ controller: UIActivityViewController,
                                itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
        picture(for: activityType)
    }
}

/// The passage's link, previewed at the top of the share sheet with the app's
/// icon. Given a bare URL, iOS fetches the preview from the website, whose
/// icon carries the installed website's WEB sash.
final class SharedLink: NSObject, UIActivityItemSource {
    let url: URL
    let subject: String
    let text: String
    let metadata = LPLinkMetadata()

    init(url: URL, title: String, subject: String, text: String = "") {
        self.url = url
        self.subject = subject
        self.text = text
        metadata.originalURL = url
        metadata.url = url
        metadata.title = title
        // The app's icon, as the onboarding shows it.
        if let icon = UIImage(named: "OnboardingLogo") {
            metadata.iconProvider = NSItemProvider(object: icon)
        }
    }

    /// The words over the link; the link alone where only a link will do (AirDrop opens it, Safari's
    /// reading list keeps it, Facebook takes nothing else).
    func item(for activity: UIActivity.ActivityType?) -> Any {
        let name = activity?.rawValue.lowercased() ?? ""
        let linkOnly = activity == .airDrop || activity == .addToReadingList || activity == .postToFacebook
            || name.contains("facebook.facebook")
        return text.isEmpty || linkOnly ? url : "\(text)\n\(url.absoluteString)"
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any {
        item(for: nil)
    }

    func activityViewController(_ controller: UIActivityViewController,
                                itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
        item(for: activityType)
    }

    func activityViewController(_ controller: UIActivityViewController,
                                subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
        subject
    }

    func activityViewControllerLinkMetadata(_ controller: UIActivityViewController) -> LPLinkMetadata? {
        metadata
    }
}

/// A file for the share sheet, written to a folder of its own in the temporary
/// directory (the caller removes the folder when the sheet closes).
enum SharedFile {
    struct BadName: Error {}

    static func write(name: String, text: String) throws -> URL {
        guard !name.isEmpty, !name.contains("/"), !name.contains("\\"), !name.contains("..") else { throw BadName() }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(name)
        try Data(text.utf8).write(to: url)
        return url
    }
}
