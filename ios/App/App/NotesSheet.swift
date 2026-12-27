import UIKit
import Capacitor
import UniformTypeIdentifiers

/// «As minhas notas», from the web app (native-notes.service.ts), which keeps
/// the order, the wording and what a row opens. Mirrors NotesSheetState in
/// native-chrome.types.ts.
struct NotesSheetState {
    struct Entry: Equatable {
        /// What notes-open reports.
        let key: String
        /// The passage, e.g. "Mateus 5,3-5".
        let label: String
        let title: String?
        /// Nil for a highlight.
        let note: String?
        /// Nil for a note on its own.
        let color: SelectionColor?
        /// The start of the verses' text; nil until loaded, or without it.
        let text: String?
        /// E.g. "Mateus 5,3, sublinhado a azul"; the row's other texts follow it.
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
                  text: entry["text"] as? String,
                  spoken: entry["spoken"] as? String ?? "")
        }
    }
}

/// A note or highlight: the system's row (symbol, passage, verses), with the
/// note under its text, as one label can't cut each to its own lines.
final class NoteEntryCell: UITableViewCell {
    let list = UIListContentView(configuration: .subtitleCell())
    let noteLabel = UILabel()
    private let noteRow = UIView()
    private var noteLeading: NSLayoutConstraint?

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        let stack = UIStackView(arrangedSubviews: [list, noteRow])
        stack.axis = .vertical
        noteLabel.adjustsFontForContentSizeCategory = true
        noteLabel.textColor = .secondaryLabel
        noteRow.addSubview(noteLabel)
        contentView.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        noteLabel.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: contentView.topAnchor),
            stack.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            noteLabel.topAnchor.constraint(equalTo: noteRow.topAnchor),
            noteLabel.bottomAnchor.constraint(equalTo: noteRow.bottomAnchor,
                                              constant: -UIListContentConfiguration.subtitleCell().directionalLayoutMargins.bottom),
            noteLabel.trailingAnchor.constraint(equalTo: contentView.layoutMarginsGuide.trailingAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    // The separator starts with the text, as under a system row.
    override func layoutSubviews() {
        super.layoutSubviews()
        guard let text = list.textLayoutGuide else { return }
        separatorInset.left = convert(text.layoutFrame, from: list).minX
    }

    func show(_ entry: NotesSheetState.Entry) {
        var content = UIListContentConfiguration.subtitleCell()
        if let color = entry.color {
            content.image = UIImage(systemName: "circle.fill")
            content.imageProperties.tintColor = color.color
        } else {
            content.image = UIImage(systemName: "note.text")
        }
        content.textProperties.font = .preferredFont(forTextStyle: .headline)
        let label = NSMutableAttributedString(string: entry.label)
        if let color = entry.color {
            label.append(NSAttributedString(string: " · \(color.name)", attributes: [
                .font: UIFont.preferredFont(forTextStyle: .subheadline),
                .foregroundColor: UIColor.secondaryLabel,
            ]))
        }
        content.attributedText = label
        // The note on one line of its own under the title, cut at two.
        let note = entry.note?.split(whereSeparator: \.isNewline).joined(separator: " ")
        let noted = [entry.title, note].compactMap { $0?.isEmpty == false ? $0 : nil }
        let below = noted.isEmpty ? nil : noted.joined(separator: "\n")
        // At the accessibility sizes a line holds a few words: twice as many cut less.
        let scale = traitCollection.preferredContentSizeCategory.isAccessibilityCategory ? 2 : 1
        let lines = (entry.title == nil ? 2 : 3) * scale
        let verses = entry.text
        content.secondaryText = verses ?? below
        content.secondaryTextProperties.numberOfLines = verses == nil ? lines : 2 * scale
        content.secondaryTextProperties.color = verses == nil ? .secondaryLabel : .label
        content.textToSecondaryTextVerticalPadding = 3
        noteRow.isHidden = verses == nil || below == nil
        noteLabel.isHidden = noteRow.isHidden
        noteLabel.text = noteRow.isHidden ? nil : below
        noteLabel.numberOfLines = lines
        noteLabel.font = content.secondaryTextProperties.font
        if !noteRow.isHidden { content.directionalLayoutMargins.bottom = 3 }
        list.configuration = content
        // The system makes the guide with the text, so only now; the note lines up with it.
        if noteLeading?.isActive != true, let text = list.textLayoutGuide {
            noteLeading = noteLabel.leadingAnchor.constraint(equalTo: text.leadingAnchor)
            noteLeading?.isActive = true
        }
        setNeedsLayout()
        accessibilityLabel = ([entry.spoken] + noted + [verses].compactMap { $0 }).joined(separator: ", ")
    }
}

/// The reader's notes and highlights as an inset grouped list, newest first.
/// A row opens its passage and closes the sheet; a long press has what else
/// can be done with it. ⋯ has «Guardar uma cópia»
/// and «Restaurar», which leave it open for the web app to refresh.
final class NotesController: UITableViewController, UIDocumentPickerDelegate {
    private enum Section: Int {
        case info, entries
    }

    /// The web app's BACKUP_MAX_BYTES: a bigger file is not one of its copies.
    static let maxBackupBytes = 5_000_000

    private static let entryCell = "entry"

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
        tableView.register(NoteEntryCell.self, forCellReuseIdentifier: Self.entryCell)
        // A grouped table pads its top when it has no header view of its own.
        tableView.tableHeaderView = UIView(frame: CGRect(x: 0, y: 0, width: 0, height: CGFloat.leastNonzeroMagnitude))
        moreItem.accessibilityLabel = "Mais"
        navigationItem.rightBarButtonItems = [closeButton(for: self), moreItem]
        // The lines a row has go by the text size: drawn again when it changes.
        NotificationCenter.default.addObserver(self, selector: #selector(textSizeChanged),
                                               name: UIContentSizeCategory.didChangeNotification, object: nil)
        render()
    }

    @objc private func textSizeChanged() { tableView.reloadData() }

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
        let last = state
        state = next
        title = state.title
        // A new menu would close an open one.
        if last.canSave != next.canSave { render() }
        guard !next.entries.isEmpty, last.entries.map(\.key) == next.entries.map(\.key),
              last.warning == next.warning, last.kept == next.kept else {
            tableView.reloadData()
            return
        }
        reconfigure(next.entries.indices.filter { last.entries[$0] != next.entries[$0] })
    }

    /// The same rows with more to show (verses arriving): the cells stay, and
    /// with them VoiceOver's place, and the top row stays where it is read.
    private func reconfigure(_ rows: [Int]) {
        guard !rows.isEmpty else { return }
        let top = tableView.indexPathsForVisibleRows?.first
        let offset = tableView.contentOffset.y
        let place = top.map { tableView.rectForRow(at: $0).minY - offset }
        UIView.performWithoutAnimation {
            tableView.reconfigureRows(at: rows.map { IndexPath(row: $0, section: Section.entries.rawValue) })
            tableView.layoutIfNeeded()
        }
        if let top, let place, offset > -tableView.adjustedContentInset.top {
            tableView.contentOffset.y = tableView.rectForRow(at: top).minY - place
        }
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
    }

    // MARK: - Toast

    /// The page's toasts while the sheet is up, over the list (ChromeViewController.showToast).
    let toast = ToastView()

    func showToast(_ message: String, symbol: String? = nil, onTap: (() -> Void)? = nil) {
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
                toast.trailingAnchor.constraint(lessThanOrEqualTo: safeArea.trailingAnchor, constant: -24),
                toast.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor, constant: -12),
            ])
        }
        toast.show(message, symbol: symbol, onTap: onTap)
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

    override func numberOfSections(in tableView: UITableView) -> Int { 2 }

    // An empty list is one row saying so, under where the notes are kept and the warning.
    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        Section(rawValue: section) == .info ? (state.warning == nil ? 0 : 1) : max(state.entries.count, 1)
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
        if Section(rawValue: indexPath.section) == .info {
            let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
            cell.backgroundColor = formRowBackground
            var content = cell.defaultContentConfiguration()
            content.image = UIImage(systemName: "exclamationmark.triangle.fill")
            content.imageProperties.tintColor = .systemOrange
            content.text = state.warning
            content.textProperties.font = .preferredFont(forTextStyle: .subheadline)
            cell.contentConfiguration = content
            cell.selectionStyle = .none
            return cell
        }
        guard !state.entries.isEmpty else { return emptyCell() }
        let cell = tableView.dequeueReusableCell(withIdentifier: Self.entryCell, for: indexPath)
        cell.backgroundColor = formRowBackground
        cell.accessibilityTraits = .button
        (cell as? NoteEntryCell)?.show(state.entries[indexPath.row])
        return cell
    }

    /// The system's empty state, as a row: over the whole view it hid the warning.
    private func emptyCell() -> UITableViewCell {
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.backgroundColor = .clear
        cell.selectionStyle = .none
        if #available(iOS 17.0, *) {
            var config = UIContentUnavailableConfiguration.empty()
            config.image = UIImage(systemName: "note.text")
            // "Ainda não há notas…. Toque num versículo…": a title, then the hint.
            let parts = state.empty.split(separator: ".", maxSplits: 1)
            config.text = parts.count == 2 ? String(parts[0]) + "." : state.empty
            config.secondaryText = parts.count == 2 ? parts[1].trimmingCharacters(in: .whitespaces) : nil
            cell.contentConfiguration = config
        } else {
            var content = cell.defaultContentConfiguration()
            content.text = state.empty
            content.textProperties.color = .secondaryLabel
            content.textProperties.alignment = .center
            cell.contentConfiguration = content
        }
        return cell
    }

    override func tableView(_ tableView: UITableView, shouldHighlightRowAt indexPath: IndexPath) -> Bool {
        Section(rawValue: indexPath.section) == .entries && !state.entries.isEmpty
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        guard Section(rawValue: indexPath.section) == .entries, !state.entries.isEmpty else { return }
        sendAndClose("notes-open", state.entries[indexPath.row].key)
    }

    /// Sent before the sheet reports closed: the web app stops listening then.
    private func sendAndClose(_ action: String, _ key: String) {
        send(action, ["key": key])
        dismiss(animated: true)
    }

    // MARK: - Long press

    override func tableView(_ tableView: UITableView, contextMenuConfigurationForRowAt indexPath: IndexPath,
                            point: CGPoint) -> UIContextMenuConfiguration? {
        guard Section(rawValue: indexPath.section) == .entries, !state.entries.isEmpty else { return nil }
        let entry = state.entries[indexPath.row]
        return UIContextMenuConfiguration(identifier: entry.key as NSString, actionProvider: { [weak self] _ in
            self?.menu(for: entry)
        })
    }

    /// A tap on the row lifted by the long press opens it, as in Notes.
    override func tableView(_ tableView: UITableView,
                            willPerformPreviewActionForMenuWith configuration: UIContextMenuConfiguration,
                            animator: UIContextMenuInteractionCommitAnimating) {
        guard let key = configuration.identifier as? String else { return }
        animator.addCompletion { [weak self] in self?.sendAndClose("notes-open", key) }
    }

    /// Only what the row has, what destroys last and apart (HIG, context menus).
    func menu(for entry: NotesSheetState.Entry) -> UIMenu {
        func action(_ title: String, _ symbol: String, _ id: String, destructive: Bool = false) -> UIAction {
            UIAction(title: title, image: UIImage(systemName: symbol),
                     attributes: destructive ? .destructive : []) { [weak self] _ in
                self?.send(id, ["key": entry.key])
            }
        }
        var actions: [UIMenuElement] = []
        if entry.note != nil {
            actions.append(UIAction(title: "Editar nota", image: UIImage(systemName: "pencil")) { [weak self] _ in
                self?.sendAndClose("notes-edit", entry.key)
            })
        }
        actions.append(action("Copiar", "doc.on.doc", "notes-copy"))
        actions.append(action("Partilhar", "square.and.arrow.up", "notes-share"))
        var removals: [UIMenuElement] = []
        if entry.color != nil {
            removals.append(action("Tirar sublinhado", "highlighter", "notes-unmark", destructive: true))
        }
        if entry.note != nil {
            removals.append(action("Apagar nota", "trash", "notes-delete", destructive: true))
        }
        return UIMenu(children: actions + [UIMenu(options: .displayInline, children: removals)])
    }
}
