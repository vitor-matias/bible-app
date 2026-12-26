import UIKit

/// Where the search looks: any mix of books, ticked in a list. «OK» sends the
/// choice once; «Cancelar», or a swipe down, keeps the old one.
final class SearchFilterController: UITableViewController {
    private let filter: SearchFilter
    private let onDone: (String) -> Void
    private var chosen: Set<String>

    init(filter: SearchFilter, onDone: @escaping (String) -> Void) {
        self.filter = filter
        self.onDone = onDone
        chosen = Set(SearchFilter.books(filter.value))
        super.init(style: .insetGrouped)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Onde pesquisar"
        tableView.backgroundColor = formBackground
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "option")
        navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [weak self] _ in
            self?.dismiss(animated: true)
        })
        navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak self] _ in
            guard let self else { return }
            // The page puts them in the Bible's order.
            onDone(chosen.sorted().joined(separator: ","))
            dismiss(animated: true)
        })
    }

    // The first section is «Toda a Bíblia», which unticks the rest.
    override func numberOfSections(in tableView: UITableView) -> Int { filter.sections.count + 1 }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        section == 0 ? 1 : filter.sections[section - 1].options.count
    }

    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        section == 0 ? nil : filter.sections[section - 1].title
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "option", for: indexPath)
        let books = self.books(at: indexPath)
        var content = cell.defaultContentConfiguration()
        content.text = books.isEmpty ? "Toda a Bíblia" : filter.sections[indexPath.section - 1].options[indexPath.row].label
        cell.contentConfiguration = content
        // As the other sheets: the system's row colour changes with the sheet's
        // elevation, and some rows kept the darker one on a phone.
        cell.backgroundColor = formRowBackground
        let ticked = books.isEmpty ? chosen.isEmpty : chosen.isSuperset(of: books)
        cell.accessoryType = ticked ? .checkmark : .none
        cell.accessibilityTraits = ticked ? [.button, .selected] : .button
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        let books = self.books(at: indexPath)
        if books.isEmpty {
            chosen = []
        } else if chosen.isSuperset(of: books) {
            chosen.subtract(books)
        } else {
            chosen.formUnion(books)
        }
        tableView.deselectRow(at: indexPath, animated: true)
        // In place: reloadData swapped cells under the finger, and moved the list.
        // Every row, as UIKit can keep ready cells that are off screen.
        tableView.reconfigureRows(at: (0..<tableView.numberOfSections).flatMap { section in
            (0..<tableView.numberOfRows(inSection: section)).map { IndexPath(row: $0, section: section) }
        })
    }

    /// The book ids of a row: one, or a block's; none for «Toda a Bíblia».
    private func books(at indexPath: IndexPath) -> [String] {
        indexPath.section == 0 ? [] : SearchFilter.books(filter.sections[indexPath.section - 1].options[indexPath.row].value)
    }
}
