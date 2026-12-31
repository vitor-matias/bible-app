import UIKit

extension ChromeViewController {
    // MARK: - Passage picker

    func presentPicker(_ data: PassagePickerData) {
        let picker = PassagePickerController(data: data) { [weak self] bookId, chapter in
            var payload: [String: Any] = ["bookId": bookId]
            if let chapter { payload["chapter"] = chapter }
            self?.plugin.send("goto", payload)
        }
        presentSheet(picker) { _ in }
    }

    func presentSearchFilter(_ filter: SearchFilter) {
        let list = SearchFilterController(filter: filter) { [weak self] value in
            self?.plugin.send("search-filter", ["value": value])
        }
        let sheet = UINavigationController(rootViewController: list)
        sheet.sheetPresentationController?.detents = [.medium(), .large()]
        sheet.sheetPresentationController?.prefersGrabberVisible = true
        searchFilterSheet = sheet
        presentSheet(sheet) { _ in }
    }

    // MARK: - Sheets

    /// Presents `sheet` now or, while the last one is still on its way out,
    /// once it has gone: a note tapped just after closing the notes used to
    /// show nothing. `done` says whether it came up. It doesn't over a sheet
    /// that stays, nor when the reader drags the closing one back up, and a
    /// sheet asked for later takes a waiting one's place: the web app follows
    /// only the latest.
    private func presentSheet(_ sheet: UIViewController, done: @escaping (Bool) -> Void) {
        dismissPassageHint()
        let host = sheetHost
        guard let current = host.presentedViewController else {
            host.present(sheet, animated: true)
            done(true)
            return
        }
        guard current.isBeingDismissed, let coordinator = current.transitionCoordinator else {
            done(false)
            return
        }
        let waiting = waitingSheet != nil
        waitingSheet?.done(false)
        waitingSheet = (sheet, done)
        guard !waiting else { return }
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            // On the next turn: UIKit lets go of the old sheet after this.
            DispatchQueue.main.async {
                guard let self, let next = self.waitingSheet else { return }
                self.waitingSheet = nil
                self.presentSheet(next.sheet, done: next.done)
            }
        }
    }

    /// Sheets stack on the +365 player's, which stays up under them.
    var sheetHost: UIViewController { Self.sheetHost(over: self, player: playerSheet) }

    static func sheetHost(over presenter: UIViewController, player: UIViewController) -> UIViewController {
        presenter.presentedViewController === player && !player.isBeingDismissed ? player : presenter
    }

    /// What the player's sheet does for a state: one player for the reader and the +365 page, so a
    /// mode switch with the podcast unchanged keeps it up (and a podcast under a dialog, inert, closes it).
    enum PlayerSheetStep: Equatable {
        case close, open, move(collapsed: Bool), stay
    }

    static func playerSheetStep(up: Bool, previous: ChromeState, next: ChromeState) -> PlayerSheetStep {
        guard next.mode == .reader || next.mode == .page, let podcast = next.podcast, !next.inert else { return .close }
        guard up else { return .open }
        return previous.podcast?.collapsed != podcast.collapsed ? .move(collapsed: podcast.collapsed) : .stay
    }

    /// The +365 player's sheet up in the reader and on the +365 page while there is a podcast, at
    /// the detent the web says; a refused present is tried again with the next
    /// state. A sheet can't be hidden in place: behind a web dialog (inert) it
    /// goes and comes back.
    var holdsPlayerSheet: Bool {
        !usesPlayerSheet && presentedViewController === playerSheet && playerSheet.presentedViewController != nil
    }

    func waitForPlayerSheetRoom() {
        guard !playerSheetWaiting else { return }
        playerSheetWaiting = true
        func poll(_ chrome: ChromeViewController) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak chrome] in
                guard let chrome else { return }
                if !chrome.holdsPlayerSheet
                    && (chrome.presentedViewController == nil
                        || chrome.presentedViewController === chrome.playerSheet
                        || chrome.state.podcast == nil) {
                    chrome.playerSheetWaiting = false
                    chrome.apply(chrome.state)
                } else {
                    poll(chrome)
                }
            }
        }
        poll(self)
    }

    func syncPlayerSheet(from previous: ChromeState, to next: ChromeState) {
        let up = presentedViewController === playerSheet && !playerSheet.isBeingDismissed
        let step = Self.playerSheetStep(up: up, previous: previous, next: next)
        guard step != .close else {
            // A sheet stacked on it goes too, and still sees itself dismissed (its -closed action).
            guard up else { return }
            // The sheet slides away over the page as it was: the toolbar and the text's
            // new room wait until it has gone (owner: ✕ made a weird animation).
            // Faded out, not slid: at the mini detent UIKit draws the sheet scaled
            // down, and its slide grew and drifted it on the way out (owner).
            playerClosing = true
            let gone: (Bool) -> Void = { [weak self] _ in
                guard let self else { return }
                self.playerClosing = false
                self.apply(self.state)
            }
            guard let window = view.window else {
                dismiss(animated: false)
                gone(true)
                return
            }
            UIView.transition(with: window, duration: 0.25, options: [.transitionCrossDissolve, .allowAnimatedContent],
                              animations: { self.dismiss(animated: false) }, completion: gone)
            return
        }
        guard let podcast = next.podcast else { return }
        playerSheet.loadViewIfNeeded()
        fitPlayerSheet()
        playerSheet.remeasure()
        switch step {
        case .open:
            guard view.window != nil else { return }
            guard presentedViewController == nil else {
                // A sheet on its way out (the picker closed as the screen turned): nothing else asks again,
                // so come back when it has gone.
                if let coordinator = presentedViewController?.transitionCoordinator {
                    coordinator.animate(alongsideTransition: nil) { [weak self] _ in
                        DispatchQueue.main.async { self.map { $0.apply($0.state) } }
                    }
                } else {
                    // A sheet still up (the picker open as the screen turned, closed later): nothing tells us when.
                    // shortcut: a 0.3 s poll while it stays, one at a time; swap for a close hook on each sheet if more come.
                    waitForPlayerSheetRoom()
                }
                return
            }
            playerSheet.prepare(collapsed: podcast.collapsed)
            present(playerSheet, animated: true)
        case .move(let collapsed):
            playerSheet.show(collapsed: collapsed, animated: true)
        case .close, .stay:
            break
        }
    }

    /// The sheet's card for the room the chrome has now (a fold or a turn changes it).
    func fitPlayerSheet() {
        playerSheet.fit(to: view.bounds.size)
        let compact = PodcastControl.isCompact(height: view.bounds.height)
        floatCard.setCompact(compact)
        floatPill.setCompact(compact)
    }

    // MARK: - Bookmarks

    /// See `presentSheet`.
    func presentBookmarks(_ state: BookmarksSheetState, done: @escaping (Bool) -> Void) {
        let bookmarks = BookmarksController(state: state, send: { [weak self] action, color in
            self?.plugin.send(action, ["color": color])
        }, onClose: { [weak self] in
            self?.plugin.send("bookmarks-closed")
        })
        let sheet = UINavigationController(rootViewController: bookmarks)
        // On iPad, a popover from the bookmark button, as Apple's apps show a
        // bar button's panel there: as a sheet the eight ribbons stretched
        // across the screen. Where the width is compact (iPhone, a narrow
        // iPad window) it becomes the sheet.
        sheet.modalPresentationStyle = .popover
        if let popover = sheet.popoverPresentationController {
            if #available(iOS 16.0, *) {
                popover.sourceItem = bookmarksItem
            } else {
                popover.barButtonItem = bookmarksItem
            }
            popover.delegate = self
            let controller = popover.adaptiveSheetPresentationController
            // Just tall enough for the two rows of ribbons and the hint, and
            // the move row when there is one.
            if #available(iOS 16.0, *) {
                controller.detents = [.custom { [weak bookmarks, weak self] _ in
                    bookmarks?.sheetHeight(width: self?.view.bounds.width ?? 0) ?? 300
                }]
            } else {
                controller.detents = [.medium()]
            }
            controller.prefersGrabberVisible = true
        }
        presentSheet(sheet) { [weak self] presented in
            if presented { self?.bookmarksSheet = bookmarks }
            done(presented)
        }
    }

    // A popover closes with a tap outside it, as Apple's do: no ✕ there.
    func presentationController(_ presentationController: UIPresentationController,
                                willPresentWithAdaptiveStyle style: UIModalPresentationStyle,
                                transitionCoordinator: UIViewControllerTransitionCoordinator?) {
        guard let bookmarks = (presentationController.presentedViewController as? UINavigationController)?
            .viewControllers.first as? BookmarksController else { return }
        bookmarks.showsClose = style != .none
    }

    // MARK: - Footnotes

    /// See `presentSheet`.
    func presentFootnotes(_ state: FootnotesSheetState, done: @escaping (Bool) -> Void) {
        // The sheet would cover a way back ("Voltar para …"): it offers it.
        let footnotes = FootnotesController(state: state, wayBack: toast.activeButton, onLink: { [weak self] index in
            self?.plugin.send("footnote-link", ["index": index])
        }, onWayBack: { [weak self] in
            self?.toast.tapped()
        }, onClose: { [weak self] in
            self?.plugin.send("footnotes-closed")
        })
        let sheet = UINavigationController(rootViewController: footnotes)
        sheet.modalPresentationStyle = .pageSheet
        if let controller = sheet.sheetPresentationController {
            // Half height leaves the verse in view; long notes pull up to full.
            controller.detents = [.medium(), .large()]
            controller.prefersGrabberVisible = true
            // Scrolling reads on at either height; the grabber resizes.
            controller.prefersScrollingExpandsWhenScrolledToEdge = false
        }
        presentSheet(sheet, done: done)
    }

    // MARK: - Report

    /// See `presentSheet`.
    func presentReport(_ state: ReportSheetState, done: @escaping (Bool) -> Void) {
        let report = ReportController(state: state, onSubmit: { [weak self] topic, details in
            self?.plugin.send("report-submit", ["topic": topic, "details": details])
        }, onClose: { [weak self] in
            self?.plugin.send("report-closed")
        })
        let sheet = UINavigationController(rootViewController: report)
        sheet.modalPresentationStyle = traitCollection.horizontalSizeClass == .regular ? .formSheet : .pageSheet
        presentSheet(sheet) { [weak self] presented in
            if presented { self?.reportSheet = report }
            done(presented)
        }
    }

    // MARK: - Note

    /// See `presentSheet`.
    func presentNote(_ state: NoteSheetState, done: @escaping (Bool) -> Void) {
        let note = NoteController(state: state, onInput: { [weak self] text in
            self?.plugin.send("note-input", ["text": text])
        }, onDelete: { [weak self] in
            self?.plugin.send("note-delete")
        }, onClose: { [weak self] text in
            self?.plugin.send("note-closed", ["text": text])
        }, onLink: { [weak self] index in
            self?.plugin.send("footnote-link", ["index": index])
        }, wayBack: state.footnotes == nil ? nil : toast.activeButton, onWayBack: { [weak self] in
            // The sheet would cover a way back, as the footnotes sheet would: it offers it.
            self?.toast.tapped()
        })
        let sheet = UINavigationController(rootViewController: note)
        sheet.modalPresentationStyle = traitCollection.horizontalSizeClass == .regular ? .formSheet : .pageSheet
        if let controller = sheet.sheetPresentationController {
            controller.detents = [.medium(), .large()]
            controller.prefersGrabberVisible = true
        }
        // Once it is up: a refused one (a second tap) must not take the hook
        // from the sheet that is already showing.
        presentSheet(sheet) { [weak self, weak note] presented in
            if presented {
                self?.toast.onChange = { [weak self, weak note] in note?.toastChanged(to: self?.toast.activeButton) }
                // The toast may have changed while the note waited behind the other sheet.
                note?.toastChanged(to: self?.toast.activeButton)
            }
            done(presented)
        }
    }

    // MARK: - Notes

    /// See `presentSheet`.
    func presentNotes(_ state: NotesSheetState, done: @escaping (Bool) -> Void) {
        let notes = NotesController(state: state, send: { [weak self] action, extra in
            self?.plugin.send(action, extra)
        }, onClose: { [weak self] in
            self?.plugin.send("notes-closed")
            // Closed with a Desfazer still offered: the page offers it on.
            if let undo = self?.notesSheet?.toast.activeButton {
                self?.notesSheet = nil
                self?.showToast(undo.message, button: true, symbol: undo.symbol, seq: self?.undoSeq)
                self?.undoFromNotes = true
            }
        })
        let sheet = UINavigationController(rootViewController: notes)
        sheet.modalPresentationStyle = traitCollection.horizontalSizeClass == .regular ? .formSheet : .pageSheet
        presentSheet(sheet) { [weak self] presented in
            if let self, presented {
                self.notesSheet = notes
                // Back from «Editar nota» with a Desfazer still offered: over the list, not under it.
                if self.undoFromNotes, let undo = self.toast.activeButton {
                    self.showToast(undo.message, button: true, symbol: undo.symbol, seq: self.undoSeq)
                }
            }
            done(presented)
        }
    }

    // MARK: - Share

    /// The Partilhar the share sheet grows from, by the action it sent: the
    /// selection's, or ⋯, whose menu keeps the chapter's while verses are chosen.
    func shareSource(for action: String?) -> UIBarButtonItem {
        action == "selection-share" ? selectionShareItem : moreItem
    }

    /// See `presentSheet`; `done` says whether something was shared.
    func presentShare(_ items: [Any], excluding: [UIActivity.ActivityType] = [], done: @escaping (Bool) -> Void) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.excludedActivityTypes = excluding
        sheet.completionWithItemsHandler = { activity, completed, _, error in
            // A cancelled target (Mail closed unsent) returns to the sheet, where
            // another can still share; a failed one answers at once.
            if !completed && activity != nil && error == nil { return }
            done(completed)
        }
        // «Guardar uma cópia» from the notes sheet: over it, from its ⋯.
        if let notes = notesSheet, let host = notes.navigationController, sheetHost.presentedViewController === host,
           !host.isBeingDismissed, host.presentedViewController == nil {
            sheet.popoverPresentationController?.sourceItem = notes.moreItem
            host.present(sheet, animated: true)
            return
        }
        // From the Partilhar tapped: the selection's, or ⋯, whose menu has the
        // chapter's. A popover on iPad; on iOS 26 the iPhone's sheet grows out
        // of it too.
        if let popover = sheet.popoverPresentationController {
            if state.mode == .reader {
                let source = shareSource(for: shareTapped)
                if #available(iOS 16.0, *) {
                    popover.sourceItem = source
                } else {
                    popover.barButtonItem = source
                }
            } else {
                popover.sourceView = view
                popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
        }
        presentSheet(sheet) { presented in
            if !presented { done(false) }
        }
    }

    // MARK: - Onboarding

    /// Queued as the other sheets are (see `presentSheet`), as on Android;
    /// `presented` says whether it came up, and `onFinish` runs only if it did.
    func presentOnboarding(
        _ steps: [OnboardingStepData],
        presented: @escaping (Bool) -> Void,
        onFinish: @escaping (Bool, String) -> Void
    ) {
        let onboarding = OnboardingController(
            steps: steps, barButton: { [weak self] in self?.barReplica($0) }, onFinish: onFinish)
        let sheet = UINavigationController(rootViewController: onboarding)
        sheet.modalPresentationStyle = traitCollection.horizontalSizeClass == .regular ? .formSheet : .pageSheet
        sheet.presentationController?.delegate = onboarding
        presentSheet(sheet, done: presented)
    }

    /// The bar button an onboarding page names, in a toolbar of its own, so
    /// that the system draws it as it draws the real one (Liquid Glass on
    /// iOS 26): the passage's title in the passage button's configuration,
    /// the real items' symbols.
    func barReplica(_ key: String) -> UIView? {
        let item: UIBarButtonItem
        switch key {
        case "passage":
            var config = passageButton.configuration ?? .plain()
            // What the bars show, whether or not they are showing it now.
            config.title = state.passageLabel.isEmpty ? "Génesis 1" : state.passageLabel
            item = UIBarButtonItem(customView: UIButton(configuration: config))
        case "search":
            item = UIBarButtonItem(image: readerSearchItem.image)
        case "text":
            item = UIBarButtonItem(image: fontItem.image)
        default:
            return nil
        }
        let bar = UIToolbar()
        bar.items = [.flexibleSpace(), item, .flexibleSpace()]
        return bar
    }
}
