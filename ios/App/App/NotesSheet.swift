import UIKit
import Capacitor
import UniformTypeIdentifiers

/// «As minhas notas», from the web app (native-notes.service.ts), which keeps
/// the order, the wording and what a row opens. Mirrors NotesSheetState in
/// native-chrome.types.ts.
struct NotesSheetState {
    struct Entry {
        /// What notes-open reports.
        let key: String
        /// The passage, e.g. "Mateus 5,3-5".
        let label: String
        let title: String?
        /// Nil for a highlight.
        let note: String?
        /// Nil for a note.
        let color: SelectionColor?
        /// E.g. "Sublinhado a azul: Mateus 5,3".
        let spoken: String
    }

    let title: String
    /// Where the notes are kept.
    let kept: String
    /// Notes are kept for this visit only; nil when they are stored.
    let warning: String?
    let canSave: Bool
    /// Shown instead of the list when it is empty.
    let empty: String
    let entries: [Entry]

    init(_ call: CAPPluginCall) {
        title = call.getString("title", "")
        kept = call.getString("kept", "")
        warning = call.getString("warning")
        canSave = call.getBool("canSave", false)
        empty = call.getString("empty", "")
        entries = (call.getArray("entries", JSObject.self) ?? []).map { entry in
            Entry(key: entry["key"] as? String ?? "",
                  label: entry["label"] as? String ?? "",
                  title: entry["title"] as? String,
                  note: entry["note"] as? String,
                  color: (entry["color"] as? [String: Any]).flatMap(SelectionColor.init),
                  spoken: entry["spoken"] as? String ?? "")
        }
    }
}

/// The reader's notes and highlights as an inset grouped list, newest first.
/// A row opens its passage and closes the sheet; ⋯ has «Guardar uma cópia»
/// and «Restaurar», which leave it open for the web app to refresh.
final class NotesController: UITableViewController, UIDocumentPickerDelegate {
    private enum Section: Int {
        case info, entries
    }

    /// The web app's BACKUP_MAX_BYTES: a bigger file is not one of its copies.
    static let maxBackupBytes = 5_000_000

    private var state: NotesSheetState
    private let send: (_ action: String, _ extra: [String: Any]) -> Void
    private let onClose: () -> Void
    private var closed = false
    /// The share sheet for «Guardar uma cópia» grows from it on iPad.
    let moreItem = UIBarButtonItem(image: UIImage(systemName: "ellipsis"), menu: nil)

    init(state: NotesSheetState, send: @escaping (String, [String: Any]) -> Void, onClose: @escaping () -> Void) {
        self.state = state
        self.send = send
        self.onClose = onClose
        super.init(style: .insetGrouped)
        title = state.title
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func viewDidLoad() {
        super.viewDidLoad()
        tableView.backgroundColor = formBackground
        // A grouped table pads its top when it has no header view of its own.
        tableView.tableHeaderView = UIView(frame: CGRect(x: 0, y: 0, width: 0, height: CGFloat.leastNonzeroMagnitude))
        moreItem.accessibilityLabel = "Mais"
        navigationItem.rightBarButtonItems = [closeButton(for: self), moreItem]
        render()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true {
            finish()
        }
    }

    /// Says the sheet is gone, once.
    private func finish() {
        guard !closed else { return }
        closed = true
        onClose()
    }

    func update(_ next: NotesSheetState) {
        state = next
        title = state.title
        render()
        tableView.reloadData()
    }

    private func render() {
        moreItem.menu = UIMenu(children: [
            UIAction(title: "Guardar uma cópia", image: UIImage(systemName: "square.and.arrow.up"),
                     attributes: state.canSave ? [] : .disabled) { [weak self] _ in
                self?.send("notes-save-copy", [:])
            },
            UIAction(title: "Restaurar", image: UIImage(systemName: "square.and.arrow.down")) { [weak self] _ in
                self?.pickBackup()
            },
        ])
        let empty = state.entries.isEmpty
        if #available(iOS 17.0, *) {
            var config = UIContentUnavailableConfiguration.empty()
            config.image = UIImage(systemName: "note.text")
            // "Ainda não há notas…. Toque num versículo…": a title, then the hint.
            let parts = state.empty.split(separator: ".", maxSplits: 1)
            config.text = parts.count == 2 ? String(parts[0]) + "." : state.empty
            config.secondaryText = parts.count == 2 ? parts[1].trimmingCharacters(in: .whitespaces) : nil
            contentUnavailableConfiguration = empty ? config : nil
        } else if empty {
            let label = UILabel()
            label.text = state.empty
            label.font = .preferredFont(forTextStyle: .body)
            label.adjustsFontForContentSizeCategory = true
            label.textColor = .secondaryLabel
            label.numberOfLines = 0
            label.textAlignment = .center
            let holder = UIView()
            label.translatesAutoresizingMaskIntoConstraints = false
            holder.addSubview(label)
            NSLayoutConstraint.activate([
                label.centerYAnchor.constraint(equalTo: holder.centerYAnchor),
                label.leadingAnchor.constraint(equalTo: holder.layoutMarginsGuide.leadingAnchor, constant: 16),
                label.trailingAnchor.constraint(equalTo: holder.layoutMarginsGuide.trailingAnchor, constant: -16),
            ])
            tableView.backgroundView = holder
        } else {
            tableView.backgroundView = nil
        }
    }

    // MARK: - Toast

    /// The page's toasts while the sheet is up, over the list (ChromeViewController.showToast).
    let toast = ToastView()

    func showToast(_ message: String, symbol: String? = nil) {
        loadViewIfNeeded()
        let host: UIView = navigationController?.view ?? view
        if toast.superview !== host {
            toast.removeFromSuperview()
            toast.translatesAutoresizingMaskIntoConstraints = false
            host.addSubview(toast)
            let safeArea = host.safeAreaLayoutGuide
            NSLayoutConstraint.activate([
                toast.centerXAnchor.constraint(equalTo: safeArea.centerXAnchor),
                toast.leadingAnchor.constraint(greaterThanOrEqualTo: safeArea.leadingAnchor, constant: 24),
                toast.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor, constant: -12),
            ])
        }
        toast.show(message, symbol: symbol)
    }

    // MARK: - Restaurar

    private func pickBackup() {
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.json], asCopy: true)
        picker.delegate = self
        present(picker, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else { return }
        let text = Self.backupText(at: url)
        try? FileManager.default.removeItem(at: url)
        // Null tells the web app to say the file isn't a copy.
        send("notes-restore", ["text": text ?? NSNull()])
    }

    /// The file's text; nil when it is over the limit, unreadable or not UTF-8.
    static func backupText(at url: URL) -> String? {
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= maxBackupBytes,
              let data = try? Data(contentsOf: url), data.count <= maxBackupBytes else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // MARK: - Table

    override func numberOfSections(in tableView: UITableView) -> Int { state.entries.isEmpty ? 0 : 2 }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        Section(rawValue: section) == .info ? (state.warning == nil ? 0 : 1) : state.entries.count
    }

    // The first section right under the bar: no empty header above it.
    override func tableView(_ tableView: UITableView, heightForHeaderInSection section: Int) -> CGFloat {
        Section(rawValue: section) == .info ? 8 : UITableView.automaticDimension
    }

    // A footer, not a header: grouped headers were uppercased before iOS 15.
    override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
        Section(rawValue: section) == .info && !state.kept.isEmpty ? state.kept : nil
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.backgroundColor = formRowBackground
        if Section(rawValue: indexPath.section) == .info {
            var content = cell.defaultContentConfiguration()
            content.image = UIImage(systemName: "exclamationmark.triangle.fill")
            content.imageProperties.tintColor = .systemOrange
            content.text = state.warning
            content.textProperties.font = .preferredFont(forTextStyle: .subheadline)
            cell.contentConfiguration = content
            cell.selectionStyle = .none
            return cell
        }
        let entry = state.entries[indexPath.row]
        var content = UIListContentConfiguration.subtitleCell()
        if let color = entry.color {
            content.image = UIImage(systemName: "circle.fill")
            content.imageProperties.tintColor = color.color
        } else {
            content.image = UIImage(systemName: "note.text")
        }
        content.text = entry.label
        content.textProperties.font = .preferredFont(forTextStyle: .headline)
        // The note on one line of its own under the title, cut at two.
        let note = entry.note?.split(whereSeparator: \.isNewline).joined(separator: " ")
        let secondary = [entry.title, note].compactMap { $0?.isEmpty == false ? $0 : nil }
        content.secondaryText = secondary.isEmpty ? nil : secondary.joined(separator: "\n")
        content.secondaryTextProperties.numberOfLines = entry.title == nil ? 2 : 3
        content.secondaryTextProperties.color = .secondaryLabel
        content.textToSecondaryTextVerticalPadding = 3
        cell.contentConfiguration = content
        cell.accessibilityLabel = ([entry.spoken] + secondary).joined(separator: ", ")
        cell.accessibilityTraits = .button
        return cell
    }

    override func tableView(_ tableView: UITableView, shouldHighlightRowAt indexPath: IndexPath) -> Bool {
        Section(rawValue: indexPath.section) == .entries
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        guard Section(rawValue: indexPath.section) == .entries else { return }
        // Sent before the sheet reports closed: the web app stops listening then.
        send("notes-open", ["key": state.entries[indexPath.row].key])
        dismiss(animated: true)
    }
}
