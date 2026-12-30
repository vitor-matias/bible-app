import UIKit
import Capacitor

/// The note sheet's content, from the web app (notes.service.ts).
struct NoteSheetState {
    /// The passage, e.g. "Mateus 5,3-4".
    let title: String
    let text: String
    let placeholder: String
    /// Under the field: where the note is kept.
    let footnote: String
    let canDelete: Bool
    /// The verse's footnotes, in the one sheet that both the pencil and the
    /// footnote marker open. Nil for the plain editor.
    let footnotes: FootnotesSheetState?
    /// Opened from the pencil: the note comes before the footnotes.
    let noteFirst: Bool
    /// The verse's words, over the field: the sheet covers the text.
    let quote: String?

    init(_ call: CAPPluginCall) {
        footnotes = call.getObject("footnotes").map { FootnotesSheetState(title: "", object: $0) }
        noteFirst = footnotes != nil && call.getBool("noteFirst", false)
        quote = call.getString("quote")
        title = call.getString("title", "")
        text = call.getString("text", "")
        placeholder = call.getString("placeholder", "")
        footnote = call.getString("footnote", "")
        canDelete = call.getBool("canDelete", false)
    }
}

/// A verse note as an iOS form: an inset grouped list with the text field,
/// the note's whereabouts under it and, for a note that exists, «Apagar nota».
/// With the verse's footnotes, their references links, what was tapped comes
/// first: from the pencil the note and «Apagar nota», else the footnotes.
/// ✕ closes it; so does swiping down. The web app saves from what it
/// is sent: `onInput` as the text changes, `onClose` once, however it closed.
final class NoteController: UITableViewController, UITextViewDelegate, UISheetPresentationControllerDelegate {
    private enum Section {
        case quote, footnotes, text, delete
    }

    private var sections: [Section] {
        (showsQuote ? [.quote] : []) + parts
    }

    /// The verse's row. Not sideways: the field and the keyboard leave it no room.
    private lazy var showsQuote = fitsQuote
    private var fitsQuote: Bool { state.quote != nil && traitCollection.verticalSizeClass != .compact }

    private var parts: [Section] {
        let note: [Section] = [.text] + (state.canDelete ? [.delete] : [])
        if state.footnotes == nil { return note }
        return state.noteFirst ? note + [.footnotes] : [.footnotes] + note
    }

    private let state: NoteSheetState
    private let onInput: (String) -> Void
    private let onDelete: () -> Void
    private let onClose: (String) -> Void
    private let onLink: (Int) -> Void
    /// A way back the sheet covers («Voltar para …»), offered over it.
    private(set) var wayBack: SheetWayBack?
    private lazy var footnotesView: FootnotesTextView? = state.footnotes.map { footnotes in
        let view = FootnotesTextView(footnotes)
        view.isScrollEnabled = false
        view.textContainerInset = UIEdgeInsets(top: 12, left: 0, bottom: 12, right: 0)
        view.textContainer.lineFragmentPadding = 0
        view.onLink = { [weak self] index in
            self?.onLink(index)
            self?.dismiss(animated: true)
        }
        return view
    }
    let textView = UITextView()
    /// Room under the rows for the way back at the sheet's foot: its height and 12-point gap.
    private var wayBackRoom: CGFloat = 0
    /// The capsule is under the keyboard while it is up: its room goes to the field then.
    private var keyboardCovers = false
    private let placeholderLabel = UILabel()
    private var closed = false
    /// The field's height: what the sheet has left above the keyboard (`fitField`).
    private lazy var fieldHeight: NSLayoutConstraint = {
        let height = textView.heightAnchor.constraint(equalToConstant: minimumFieldHeight)
        // Below required: the cell's own height settles it while it is being sized.
        height.priority = .defaultHigh
        return height
    }()
    static let minimumFieldHeight: CGFloat = 140
    /// With footnotes the field gives way, so «Apagar nota» stays above the keyboard.
    static let minimumFieldHeightUnderFootnotes: CGFloat = 96
    var minimumFieldHeight: CGFloat {
        state.footnotes == nil ? Self.minimumFieldHeight : Self.minimumFieldHeightUnderFootnotes
    }

    init(state: NoteSheetState,
         onInput: @escaping (String) -> Void,
         onDelete: @escaping () -> Void,
         onClose: @escaping (String) -> Void,
         onLink: @escaping (Int) -> Void = { _ in },
         wayBack: (message: String, symbol: String?)? = nil,
         onWayBack: @escaping () -> Void = {}) {
        self.state = state
        self.onLink = onLink
        self.wayBack = wayBack.map { SheetWayBack($0, onTap: onWayBack) }
        self.onInput = onInput
        self.onDelete = onDelete
        self.onClose = onClose
        super.init(style: .insetGrouped)
        title = state.title
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    var text: String { textView.text }

    override func viewDidLoad() {
        super.viewDidLoad()
        tableView.backgroundColor = formBackground
        tableView.keyboardDismissMode = .interactive
        // A grouped table pads its top when it has no header view of its own.
        tableView.tableHeaderView = UIView(frame: CGRect(x: 0, y: 0, width: 0, height: CGFloat.leastNonzeroMagnitude))
        for name in [UIResponder.keyboardDidShowNotification, UIResponder.keyboardDidHideNotification,
                     UIResponder.keyboardDidChangeFrameNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged), name: name, object: nil)
        }
        // ✕, as the other sheets: the note is saved as it is typed.
        let close = closeButton(for: self)
        close.accessibilityLabel = "Fechar"
        navigationItem.rightBarButtonItem = close

        textView.text = state.text
        textView.font = .preferredFont(forTextStyle: .body)
        textView.adjustsFontForContentSizeCategory = true
        textView.textColor = .label
        textView.backgroundColor = .clear
        textView.textContainerInset = UIEdgeInsets(top: 11, left: 0, bottom: 11, right: 0)
        textView.textContainer.lineFragmentPadding = 0
        textView.delegate = self
        textView.accessibilityLabel = "Nota"

        placeholderLabel.text = state.placeholder
        placeholderLabel.font = .preferredFont(forTextStyle: .body)
        placeholderLabel.adjustsFontForContentSizeCategory = true
        placeholderLabel.textColor = .placeholderText
        placeholderLabel.numberOfLines = 0
        placeholderLabel.isAccessibilityElement = false
        placeholderLabel.isHidden = !state.text.isEmpty
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        guard let wayBack else { return }
        // The last rows scroll clear of it, where it's at the sheet's foot (its 12-point gap).
        if let button = wayBack.attach(to: self) {
            wayBackRoom = button.frame.height + 12
            tableView.contentInset.bottom = keyboardCovers ? 0 : wayBackRoom
        }
        // VoiceOver stays within the sheet, a modal view: it has it on the footnotes and the field.
        footnotesView?.accessibilityCustomActions = [wayBack.accessibilityAction]
        textView.accessibilityCustomActions = [wayBack.accessibilityAction]
    }

    /// The page's toast changed: unless it still offers the same way back, the
    /// copy goes, as tapping it would do nothing but close the sheet.
    func toastChanged(to active: (message: String, symbol: String?)?) {
        guard let wayBack, active?.message != wayBack.message else { return }
        wayBack.detach()
        self.wayBack = nil
        guard isViewLoaded else { return }
        footnotesView?.accessibilityCustomActions = nil
        textView.accessibilityCustomActions = nil
        wayBackRoom = 0
        tableView.contentInset.bottom = 0
        fitField()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        wayBack?.fade(to: 0)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        wayBack?.fade(to: 1)
        // With footnotes the keyboard waits for a tap in the field: it would
        // cover what was tapped to be read.
        if state.footnotes == nil { textView.becomeFirstResponder() }
        fitField()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true {
            wayBack?.detach()
            finish()
        }
    }

    /// Says the sheet is gone, once.
    func finish() {
        guard !closed else { return }
        closed = true
        onClose(textView.text)
    }

    func textViewDidChange(_ textView: UITextView) {
        placeholderLabel.isHidden = !textView.text.isEmpty
        onInput(textView.text)
        // The cell grows with the text.
        tableView.performBatchUpdates(nil)
        if state.noteFirst { fitField() }
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            guard let self else { return }
            // The verse's row, gone or back with the height: the others stay as
            // they are, the field with its keyboard.
            if self.showsQuote != self.fitsQuote {
                self.showsQuote = self.fitsQuote
                self.tableView.performBatchUpdates {
                    if self.showsQuote {
                        self.tableView.insertSections([0], with: .none)
                    } else {
                        self.tableView.deleteSections([0], with: .none)
                    }
                }
            }
            self.fitField()
            self.uncoverField()
        }
    }

    /// Turned sideways, UIKit scrolls the field up to its caret while it is still
    /// tall: once short, the line being typed was under the bar.
    private func uncoverField() {
        guard textView.isFirstResponder, state.footnotes == nil else { return }
        // After the rows' own updates: as they end, they put the old offset back.
        tableView.performBatchUpdates(nil) { [weak self] _ in
            guard let self else { return }
            let top = self.tableView.rectForRow(at: self.textPath).minY - self.tableView.adjustedContentInset.top
            // Not by assigning it: UIKit's scroll to the caret, still running, would go on.
            self.tableView.setContentOffset(CGPoint(x: 0, y: min(self.tableView.contentOffset.y, top)), animated: false)
        }
    }

    /// The field takes the height the bar, the footnote, «Apagar nota» and the
    /// keyboard leave, so the form has no dead space; it scrolls its own text.
    /// Above the footnotes (from the pencil) it shows the whole note, up to a
    /// quarter of the screen and short of what hides them: their header and first
    /// line stay in sight. At the largest text three lines of the note come first.
    private func fitField() {
        let visible = tableView.bounds.height - tableView.adjustedContentInset.top - tableView.adjustedContentInset.bottom
        let field = tableView.rectForRow(at: textPath).height
        // The table's own rows, not contentSize, which lags a resize.
        let footnotesSection = sections.firstIndex(of: .footnotes)
        let noteEnd = state.noteFirst ? (footnotesSection ?? 1) - 1 : sections.count - 1
        let others = tableView.rect(forSection: noteEnd).maxY - field
        var height = (visible - others).rounded(.down)
        if state.noteFirst, let footnotesSection, textView.bounds.width > 0 {
            let whole = textView.sizeThatFits(CGSize(width: textView.bounds.width, height: .greatestFiniteMagnitude)).height
            let line = textView.font?.lineHeight ?? 22
            // Typing, the footnotes may go under the keyboard.
            let peek = textView.isFirstResponder ? 0 : tableView.rectForHeader(inSection: footnotesSection).height + 2 * line
            let quarter = (view.window?.bounds.height ?? visible) / 4
            height = min(whole.rounded(.up), max(3 * line, min(quarter, height - peek)).rounded(.down))
        }
        // Sideways the keyboard can leave less than the floor: a field kept taller
        // had the line being typed under it.
        height = max(min(minimumFieldHeight, max(44, visible.rounded(.down) - 16)), height)
        guard abs(height - field) > 0.5, field > 0 else { return }
        fieldHeight.constant = height
        UIView.performWithoutAnimation { tableView.performBatchUpdates(nil) }
    }

    /// Half height or whole, the sheet shows more or less of the note.
    func sheetPresentationControllerDidChangeSelectedDetentIdentifier(_ sheet: UISheetPresentationController) {
        // After the sheet's own layout, at its new height.
        guard state.noteFirst else { return }
        DispatchQueue.main.async { [weak self] in self?.fitField() }
    }

    // Not from viewDidLayoutSubviews: resizing the row there loops layout.
    @objc private func keyboardChanged(_ notification: Notification) {
        let keyboard = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect ?? .zero
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            // The room goes to the field only where the keyboard is over the capsule:
            // an undocked one elsewhere leaves it showing, and the rows clear of it.
            var covers = notification.name != UIResponder.keyboardDidHideNotification
                && self.view.window.map { keyboard.intersects($0.bounds) } == true
            if covers, let window = self.view.window, let button = self.wayBack?.button {
                covers = window.convert(keyboard, from: nil).intersects(button.convert(button.bounds, to: window))
            }
            self.keyboardCovers = covers
            self.tableView.contentInset.bottom = self.keyboardCovers ? 0 : self.wayBackRoom
            self.fitField()
            self.uncoverField()
            // Under footnotes the field can sit below the keyboard: it comes up,
            // and above them «Apagar nota» with it.
            if self.textView.isFirstResponder, self.state.footnotes != nil {
                if self.state.noteFirst, let delete = self.sections.firstIndex(of: .delete) {
                    let note = self.tableView.rectForRow(at: self.textPath)
                        .union(self.tableView.rectForRow(at: IndexPath(row: 0, section: delete)))
                    self.tableView.scrollRectToVisible(note, animated: true)
                } else {
                    self.tableView.scrollToRow(at: self.textPath, at: .none, animated: true)
                }
            }
        }
    }

    private var textPath: IndexPath { IndexPath(row: 0, section: sections.firstIndex(of: .text) ?? 0) }

    // MARK: - Table

    // The field right under the bar, as in Notes: no empty header above it.
    override func tableView(_ tableView: UITableView, heightForHeaderInSection section: Int) -> CGFloat {
        section == 0 && (state.footnotes == nil || showsQuote) ? 8 : UITableView.automaticDimension
    }

    // With footnotes the two parts are named, as a form's groups are: the gap
    // between them then has its purpose, and its normal size.
    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        guard state.footnotes != nil else { return nil }
        switch sections[section] {
        case .footnotes: return "Notas de rodapé"
        case .text: return "Notas pessoais"
        case .quote, .delete: return nil
        }
    }

    override func numberOfSections(in tableView: UITableView) -> Int { sections.count }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { 1 }

    override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
        sections[section] == .text ? state.footnote : nil
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.backgroundColor = formRowBackground
        if sections[indexPath.section] == .footnotes, let footnotesView {
            cell.selectionStyle = .none
            footnotesView.translatesAutoresizingMaskIntoConstraints = false
            cell.contentView.addSubview(footnotesView)
            let margins = cell.contentView.layoutMarginsGuide
            NSLayoutConstraint.activate([
                footnotesView.leadingAnchor.constraint(equalTo: margins.leadingAnchor),
                footnotesView.trailingAnchor.constraint(equalTo: margins.trailingAnchor),
                footnotesView.topAnchor.constraint(equalTo: cell.contentView.topAnchor),
                footnotesView.bottomAnchor.constraint(equalTo: cell.contentView.bottomAnchor),
            ])
            return cell
        }
        if sections[indexPath.section] == .quote {
            var content = cell.defaultContentConfiguration()
            content.text = state.quote
            content.textProperties.numberOfLines = 3
            content.textProperties.color = .secondaryLabel
            content.textProperties.font = .preferredFont(forTextStyle: .subheadline)
            cell.contentConfiguration = content
            cell.selectionStyle = .none
            cell.clipsToBounds = true
            return cell
        }
        if sections[indexPath.section] == .delete {
            var content = cell.defaultContentConfiguration()
            content.text = "Apagar nota"
            content.textProperties.color = .systemRed
            content.textProperties.alignment = .center
            cell.contentConfiguration = content
            return cell
        }
        cell.selectionStyle = .none
        for view in [textView, placeholderLabel] as [UIView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            cell.contentView.addSubview(view)
        }
        let margins = cell.contentView.layoutMarginsGuide
        NSLayoutConstraint.activate([
            textView.leadingAnchor.constraint(equalTo: margins.leadingAnchor),
            textView.trailingAnchor.constraint(equalTo: margins.trailingAnchor),
            textView.topAnchor.constraint(equalTo: cell.contentView.topAnchor),
            textView.bottomAnchor.constraint(equalTo: cell.contentView.bottomAnchor),
            fieldHeight,
            placeholderLabel.leadingAnchor.constraint(equalTo: textView.leadingAnchor),
            placeholderLabel.trailingAnchor.constraint(equalTo: textView.trailingAnchor),
            placeholderLabel.topAnchor.constraint(equalTo: textView.topAnchor, constant: 11),
        ])
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        guard sections[indexPath.section] == .delete else { return }
        onDelete()
        dismiss(animated: true)
    }
}
