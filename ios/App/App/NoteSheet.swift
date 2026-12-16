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

    init(_ call: CAPPluginCall) {
        title = call.getString("title", "")
        text = call.getString("text", "")
        placeholder = call.getString("placeholder", "")
        footnote = call.getString("footnote", "")
        canDelete = call.getBool("canDelete", false)
    }
}

/// A verse note as an iOS form: an inset grouped list with the text field,
/// the note's whereabouts under it and, for a note that exists, «Apagar nota».
/// Concluído closes it; so does swiping down. The web app saves from what it
/// is sent: `onInput` as the text changes, `onClose` once, however it closed.
final class NoteController: UITableViewController, UITextViewDelegate {
    private enum Section: Int {
        case text, delete
    }

    private let state: NoteSheetState
    private let onInput: (String) -> Void
    private let onDelete: () -> Void
    private let onClose: (String) -> Void
    private let textView = UITextView()
    private let placeholderLabel = UILabel()
    private var closed = false

    init(state: NoteSheetState,
         onInput: @escaping (String) -> Void,
         onDelete: @escaping () -> Void,
         onClose: @escaping (String) -> Void) {
        self.state = state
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
        let done = UIBarButtonItem(title: "Concluído", primaryAction: UIAction { [weak self] _ in
            self?.dismiss(animated: true)
        })
        if #available(iOS 26.0, *) {
            done.style = .prominent
        } else {
            done.style = .done
        }
        navigationItem.rightBarButtonItem = done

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

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        textView.becomeFirstResponder()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true {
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
    }

    // MARK: - Table

    override func numberOfSections(in tableView: UITableView) -> Int { state.canDelete ? 2 : 1 }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { 1 }

    override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
        Section(rawValue: section) == .text ? state.footnote : nil
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.backgroundColor = formRowBackground
        if Section(rawValue: indexPath.section) == .delete {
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
            textView.heightAnchor.constraint(greaterThanOrEqualToConstant: 140),
            placeholderLabel.leadingAnchor.constraint(equalTo: textView.leadingAnchor),
            placeholderLabel.trailingAnchor.constraint(equalTo: textView.trailingAnchor),
            placeholderLabel.topAnchor.constraint(equalTo: textView.topAnchor, constant: 11),
        ])
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        guard Section(rawValue: indexPath.section) == .delete else { return }
        onDelete()
        dismiss(animated: true)
    }
}
