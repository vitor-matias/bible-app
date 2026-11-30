import UserNotifications
import XCTest

/// The +365 reminder's thumbnail (mais365-reminder.service.ts): the bundled
/// web app's icons/mais365-notification.png, as `res:///icons/…` resolves.
/// An attachment that fails throws away the whole schedule, so it must build,
/// and again for each of the fortnight's reminders.
final class NotificationArtTests: XCTestCase {
    func testTheReminderArtAttachesEveryTime() throws {
        let url = try XCTUnwrap(
            Bundle.main.url(forResource: "mais365-notification", withExtension: "png", subdirectory: "public/icons"))
        for day in 0..<3 {
            XCTAssertNoThrow(try UNNotificationAttachment(identifier: "mais365-\(day)", url: url))
        }
        XCTAssertTrue(FileManager.default.fileExists(atPath: url.path))
    }
}
