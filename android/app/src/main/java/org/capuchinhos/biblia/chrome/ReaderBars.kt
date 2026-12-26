package org.capuchinhos.biblia.chrome

import androidx.compose.material3.LocalContentColor
import android.content.pm.PackageManager
import android.view.HapticFeedbackConstants
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.BottomAppBarDefaults
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FlexibleBottomAppBar
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.FloatingToolbarDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PlainTooltip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TooltipAnchorPosition
import androidx.compose.material3.TooltipBox
import androidx.compose.material3.TooltipDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberTooltipState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.floor
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.capuchinhos.biblia.R

// MARK: - Reader

/** Above this text scale the section heading leaves the bar: the passage keeps its room. */
internal const val SUBTITLE_MAX_FONT_SCALE = 1.3f

/**
 * A sheet or the bars leaving ends the tip for this launch only if it has been
 * seen: one not shown yet waits for the title. A toast only hides it (review).
 */
internal fun passageHintEnds(shown: Boolean, sheetOpen: Boolean, collapsed: Boolean): Boolean =
    shown && (sheetOpen || collapsed)

internal fun subtitleFits(fontScale: Float) = fontScale < SUBTITLE_MAX_FONT_SCALE

/**
 * The reader's top bar height in dp: [base] (Material's 64, 56 in a short
 * window), or taller where large text needs it. The heading's line is
 * reserved whether or not a heading shows, or the bar, and the web page's
 * text under it, would jump each time one scrolls in or out.
 */
internal fun readerBarHeightDp(base: Float, titleLine: Float, subtitleLine: Float, fontScale: Float): Float =
    maxOf(base, titleLine + (if (subtitleFits(fontScale)) subtitleLine else 0f) + 8f)

@Composable
private fun readerBarHeight(): Dp {
    val typography = MaterialTheme.typography
    val base = if (LocalConfiguration.current.screenHeightDp < 480) 56f else BarMetrics.topBar
    val density = LocalDensity.current
    return with(density) {
        readerBarHeightDp(
            base,
            typography.titleLargeEmphasized.lineHeight.toDp().value,
            typography.bodyMedium.lineHeight.toDp().value,
            fontScale,
        ).dp
    }
}

/**
 * The reader's bars, Material's way: the passage is the top bar's title, and
 * the bars scroll away with the text and come back when it scrolls up (the
 * web app says when: `collapsed`). They stay composed and slide off the
 * screen, so coming back costs no rebuilding while the page scrolls. The
 * chapter arrows wait in the bottom corners while the bars show; auto-scroll's
 * control floats over the text, between them. While the reader listens, the
 * +365 card has the arrows' place instead.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ReaderBars(chrome: ChromeController, state: ChromeState, barColor: Color, page: Color) {
    val enabled = !state.inert
    val collapsed = chrome.collapsed
    val density = LocalDensity.current
    val showSubtitle = state.subtitle != null && subtitleFits(density.fontScale)
    val barHeight = readerBarHeight()
    SideEffect { chrome.onTopBarHeight(barHeight.value) }
    // Material's motion for bars leaving and coming back: out quickly,
    // easing in. Off with animations, it snaps.
    val away by animateFloatAsState(
        if (collapsed) 1f else 0f,
        if (collapsed) tween(150, easing = FastOutLinearInEasing) else tween(200, easing = LinearOutSlowInEasing),
        label = "bars",
    )
    val statusInsets = WindowInsets.statusBars.union(WindowInsets.displayCutout)
    val statusTop = statusInsets.getTop(density)
    val barPx = with(density) { barHeight.toPx() }
    // Verses chosen: Material's contextual bars. The top one has ✕ and the
    // verses' reference, the bottom one what to do with them.
    val selecting = state.selectionTitle != null
    val topColor = if (selecting) MaterialTheme.colorScheme.secondaryContainer else barColor
    Box(Modifier.fillMaxSize()) {
        // Slid up past the screen's edge while away, so nothing over the
        // status bar can be tapped.
        Box(
            Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .windowInsetsPadding(statusInsets.only(WindowInsetsSides.Top))
                .graphicsLayer { translationY = -away * (barPx + statusTop) }
                .inert(away == 1f),
        ) {
            val filter = state.filterPlaceholder?.takeIf { state.filterOpen }
            TopAppBar(
                navigationIcon = {
                    if (selecting) {
                        BarButton(R.drawable.ic_close, "Cancelar seleção", enabled) { chrome.send("selection-done") }
                    } else if (filter != null) {
                        BarButton(R.drawable.ic_arrow_back, "Fechar", enabled) { chrome.send("filter-close") }
                    }
                },
                title = {
                    if (selecting) {
                        SelectionTitle(state.selectionTitle.orEmpty(), state.selectionLabel)
                    } else if (filter != null) {
                        FilterField(chrome, state, filter, enabled)
                    } else {
                        PassageTitle(chrome, state, enabled, showSubtitle)
                    }
                },
                actions = {
                    if (filter == null && !selecting) {
                        // As many as the width holds, by priority; the rest in ⋮ (owner, M3). Drawn in the bar's own
                        // order, not the priority's: as on the iPhone and the web, Search last.
                        val shown = barActionsShown(state, LocalConfiguration.current.screenWidthDp)
                        if (BarAction.Appearance in shown) {
                            BarButton(R.drawable.ic_format_size, "Texto e aparência", enabled) {
                                chrome.present(Sheet.Appearance)
                            }
                        }
                        if (BarAction.Podcast in shown) {
                            BarButton(R.drawable.ic_mais365_star, podcastLabel(state.podcastBadge, state.podcastUpToDate), enabled, dot = state.podcastBadge, glow = state.podcastUpToDate) { chrome.send("plan") }
                        }
                        if (BarAction.Listen in shown) {
                            // Its chapter playing: filled in the accent, Material's selected icon button; a tap closes the player.
                            BarButton(
                                if (state.listening) R.drawable.ic_headphones_filled else R.drawable.ic_headphones,
                                listenLabel(state.listening),
                                enabled,
                                tint = if (state.listening) MaterialTheme.colorScheme.primary else null,
                            ) {
                                chrome.send("listen")
                            }
                        }
                        if (BarAction.Bookmarks in shown) BookmarksButton(chrome, state, enabled)
                        if (BarAction.Search in shown) {
                            BarButton(R.drawable.ic_search, "Pesquisar", enabled) { chrome.send("search") }
                        }
                        MoreMenu(chrome, state, enabled, shown)
                    }
                },
                expandedHeight = barHeight,
                windowInsets = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal),
                colors = barColors(topColor),
            )
        }
        // Under the bar; while it is away, under the status bar's band.
        val showProgress by remember { derivedStateOf { chrome.progress != null } }
        if (showProgress) {
            Box(
                Modifier
                    .align(Alignment.TopCenter)
                    .windowInsetsPadding(statusInsets.only(WindowInsetsSides.Top))
                    .padding(top = barHeight)
                    .graphicsLayer { translationY = -away * barPx },
            ) {
                ReadingProgress { chrome.progress ?: 0f }
            }
        }
        // The status bar keeps a band of its own: the text scrolls under the
        // bar, never under the clock. Drawn last, over the bar sliding away.
        Box(
            Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .windowInsetsTopHeight(statusInsets)
                .background(animateColorAsState(if (collapsed) page else topColor, label = "status bar").value)
                .scrim(backdropScrim(state.inert)),
        )

        val bottomInsets = WindowInsets.navigationBars.union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
        val bottomPx = bottomInsets.getBottom(density) +
            with(density) { (FloatingToolbarDefaults.ScreenOffset + BarMetrics.chapterButton.dp).toPx() }
        // The contextual bar for chosen verses replaces the arrows while any are chosen.
        // Held over while the bar fades out, when the state has none: its
        // Sublinhar would drop and the other buttons jump.
        var lastColors by remember { mutableStateOf(emptyList<MarkColor>()) }
        var lastColor by remember { mutableStateOf<String?>(null) }
        if (selecting) {
            lastColors = state.selectionColors
            lastColor = state.selectionColor
        }
        Crossfade(
            targetState = selecting,
            modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth(),
            label = "selection",
        ) { shown ->
        if (shown) {
            SelectionBar(chrome, lastColors, lastColor, enabled)
            return@Crossfade
        }
        Box(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(bottomInsets)
                .padding(bottom = FloatingToolbarDefaults.ScreenOffset),
            contentAlignment = Alignment.BottomCenter,
        ) {
            // While the +365 player is up, its ⏮ ⏭ stand in for them.
            if (chapterArrowsShow(state)) {
                Box(
                    Modifier
                        .graphicsLayer { translationY = away * bottomPx }
                        .inert(away == 1f),
                ) {
                    ChapterArrows(chrome, state, enabled && away == 0f)
                }
            } else if (state.filterPlaceholder != null && !state.filterOpen) {
                // A list's filter, in the arrow's corner on a page without them.
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp)
                        .graphicsLayer { translationY = away * bottomPx }
                        .inert(away == 1f),
                    horizontalArrangement = Arrangement.End,
                ) {
                    ChapterButton(R.drawable.ic_filter_list, "Filtrar", enabled && away == 0f) { chrome.send("filter") }
                }
            }
        }
        }
        // Over the text, anywhere between the bars as they rest. Playing, it
        // stays while they hide for reading; paused, it goes with them, as on
        // iOS. Not over a panel, which the bars make way for too.
        AnimatedVisibility(
            visible = state.autoScroll != null && state.podcast == null && !state.inert &&
                (state.autoScroll?.playing == true || !collapsed),
            modifier = Modifier
                .fillMaxSize()
                .windowInsetsPadding(statusInsets.only(WindowInsetsSides.Top))
                .padding(top = barHeight + AUTO_SCROLL_GAP)
                .windowInsetsPadding(bottomInsets)
                .padding(bottom = FloatingToolbarDefaults.ScreenOffset + BarMetrics.chapterButton.dp + AUTO_SCROLL_GAP)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))
                .padding(horizontal = 16.dp),
            enter = fadeIn(),
            exit = fadeOut(),
        ) {
            state.autoScroll?.let { AutoScrollControl(chrome, it, enabled) }
        }
    }
}

/** The selection bar's plain buttons, after Sublinhar, in order. */
internal val SELECTION_ACTIONS = listOf(
    Triple(R.drawable.ic_edit_note, "Nota", "selection-note"),
    Triple(R.drawable.ic_content_copy, "Copiar", "selection-copy"),
    Triple(R.drawable.ic_share, "Partilhar", "selection-share"),
)

/** A touch target, which an icon button takes, and the air the row keeps to spare for each pair of neighbours. */
private const val ICON_BUTTON_DP = 48f
private const val BUTTON_GAP_DP = 8f

/**
 * Which of the selection bar's buttons say their name: all four on a wide
 * screen; else Sublinhar and Nota, the two whose icons read as two pencils,
 * beside Copiar and Partilhar's icons, where their [words] buttons fit [room];
 * else none. Widths in dp.
 */
internal fun selectionWords(screenWidthDp: Int, fontScale: Float, room: Float, words: List<Float>): Set<String> {
    if (screenWidthDp >= 480 && fontScale <= 1.3f) return setOf("Sublinhar", "Nota", "Copiar", "Partilhar")
    val width = words.sum() + 2 * ICON_BUTTON_DP + (words.size + 1) * BUTTON_GAP_DP
    return if (width <= room) setOf("Sublinhar", "Nota") else emptySet()
}

/** A Material text button with a leading icon, its label on one line. */
@Composable
private fun WordButton(@DrawableRes icon: Int, label: String, enabled: Boolean, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = enabled, contentPadding = ButtonDefaults.TextButtonWithIconContentPadding) {
        Icon(painterResource(icon), contentDescription = null, Modifier.size(ButtonDefaults.IconSize))
        Spacer(Modifier.width(ButtonDefaults.IconSpacing))
        Text(label, maxLines = 1, softWrap = false)
    }
}

/** How wide a [WordButton] saying each of [labels] is, in dp. */
@Composable
private fun wordButtonWidths(labels: List<String>): List<Float> {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val style = MaterialTheme.typography.labelLarge
    val padding = ButtonDefaults.TextButtonWithIconContentPadding
    val direction = LocalLayoutDirection.current
    val around = padding.calculateStartPadding(direction) + padding.calculateEndPadding(direction) +
        ButtonDefaults.IconSize + ButtonDefaults.IconSpacing
    return labels.map { label ->
        val text = with(density) { measurer.measure(label, style, maxLines = 1).size.width.toDp() }
        maxOf(ButtonDefaults.MinWidth, around + text).value
    }
}

/**
 * The contextual top bar's title: "Sl 119,103-105", which TalkBack says in
 * full. Not a live region: the page announces each verse chosen.
 */
@Composable
private fun SelectionTitle(title: String, label: String?) {
    val view = LocalView.current
    LaunchedEffect(title) { view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK) }
    Text(
        title,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.semantics { contentDescription = label ?: title },
    )
}

/**
 * Material 3's bottom app bar for chosen verses, actions only: highlight (a
 * menu of colours), note, copy and share. Words where they fit ([selectionWords]).
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SelectionBar(chrome: ChromeController, colors: List<MarkColor>, current: String?, enabled: Boolean) {
    // As tall as the arrows' row it replaces: Material's 80 dp one made the page
    // shorter, and a paged view laid its lines out again.
    FlexibleBottomAppBar(
        containerColor = MaterialTheme.colorScheme.secondaryContainer,
        contentPadding = BottomAppBarDefaults.ContentPadding,
        horizontalArrangement = Arrangement.Start,
        expandedHeight = BarMetrics.selectionBar.dp,
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val words = selectionWords(
                LocalConfiguration.current.screenWidthDp,
                LocalDensity.current.fontScale,
                maxWidth.value,
                wordButtonWidths(if (colors.isEmpty()) listOf("Nota") else listOf("Sublinhar", "Nota")),
            )
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceEvenly, Alignment.CenterVertically) {
                if (colors.isNotEmpty()) {
                    var open by remember { mutableStateOf(false) }
                    Box {
                        if ("Sublinhar" in words) {
                            WordButton(R.drawable.ic_ink_highlighter, "Sublinhar", enabled) { open = true }
                        } else {
                            BarButton(R.drawable.ic_ink_highlighter, "Sublinhar", enabled) { open = true }
                        }
                        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                            fun mark(id: String) {
                                open = false
                                chrome.sendWithColor("selection-mark", id)
                            }
                            DropdownMenuItem(
                                text = { Text("Sem cor") },
                                onClick = { mark("none") },
                                modifier = if (current == "none") Modifier.semantics { selected = true } else Modifier,
                                trailingIcon = if (current == "none") {
                                    { Icon(painterResource(R.drawable.ic_check), contentDescription = "Selecionado") }
                                } else {
                                    null
                                },
                                leadingIcon = {
                                    Box(Modifier.size(20.dp).border(2.dp, MaterialTheme.colorScheme.outline, CircleShape))
                                },
                            )
                            for (color in colors) {
                                DropdownMenuItem(
                                    text = { Text(color.name) },
                                    onClick = { mark(color.id) },
                                    modifier = if (color.id == current) Modifier.semantics { selected = true } else Modifier,
                                    leadingIcon = { Box(Modifier.size(20.dp).background(Color(color.swatch), CircleShape)) },
                                    trailingIcon = if (color.id == current) {
                                        { Icon(painterResource(R.drawable.ic_check), contentDescription = "Selecionado") }
                                    } else {
                                        null
                                    },
                                )
                            }
                        }
                    }
                }
                for ((icon, label, action) in SELECTION_ACTIONS) {
                    if (label in words) {
                        WordButton(icon, label, enabled) { chrome.send(action) }
                    } else {
                        BarButton(icon, label, enabled) { chrome.send(action) }
                    }
                }
            }
        }
    }
}

/** Auto-scroll's control keeps this far from the bars and the arrows. */
private val AUTO_SCROLL_GAP = BarMetrics.floatingGap.dp

/** How long between the ▾'s two bobs while the tip is up. */
private const val PASSAGE_HINT_BOB_EVERY_MS = 8000L

/** How long the tip stays a launch: back on the next until the title is tapped. */
private const val PASSAGE_HINT_SHOWN_MS = 10_000L

/**
 * "Mateus 5 ▾", the button to the book and chapter picker, with the heading
 * of the section being read under it. The heading is the page's own, which
 * TalkBack reaches there: here it would only be said again at every section.
 * Its name starts with what it shows ("Gn 1, …"), so Voice Access finds it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PassageTitle(chrome: ChromeController, state: ChromeState, enabled: Boolean, showSubtitle: Boolean) {
    BoxWithConstraints {
        // Emphasized (Material 3 Expressive): the passage, and the way to
        // another, stands out from the bar's icons. SemiBold: the style's own
        // Medium drew as Regular with the system's Roboto (API 37 emulator).
        val style = MaterialTheme.typography.titleLargeEmphasized.copy(fontWeight = FontWeight.SemiBold)
        val labels = listOf(state.passageLabel) + state.passageShortLabels
        val fitted = fittedPassage(labels, style, maxWidth)
        val label = labels[fitted.index]
        val spoken = state.passageAccessibilityLabel
        val name = if (spoken.contains(label, ignoreCase = true)) spoken else "$label, $spoken"
        // For a reader who has never opened the picker (the web app decides):
        // a tip under the title that stays until they tap it, and the ▾
        // bobbing twice now and then. It goes for this launch with the title
        // (a sheet or a toast over it, the bars hiding as the text is read).
        val tooltip = rememberTooltipState(isPersistent = true)
        val nudge = remember { Animatable(0f) }
        val titleAway = chrome.sheet != null || chrome.collapsed || chrome.toast != null
        var shown by remember { mutableStateOf(false) }
        LaunchedEffect(chrome.passageHint, titleAway, chrome.toast) {
            // Gone with the title (the bars hiding as the text is read): not
            // back this launch, over the text again (blind playtest).
            if (chrome.passageHint && passageHintEnds(shown, chrome.sheet != null, chrome.collapsed)) chrome.endPassageHint()
            if (!chrome.passageHint || titleAway) return@LaunchedEffect
            shown = true
            try {
                coroutineScope {
                    // Not for minutes over the title: ten seconds a launch, back
                    // on the next until the passage is used.
                    launch {
                        delay(PASSAGE_HINT_SHOWN_MS)
                        chrome.endPassageHint()
                    }
                    while (true) {
                        // Shown again if it was dismissed (a touch elsewhere).
                        if (!tooltip.isVisible) launch { tooltip.show() }
                        repeat(2) {
                            nudge.animateTo(5f, tween(200, easing = CubicBezierEasing(0.3f, 0f, 0f, 1f)))
                            nudge.animateTo(0f, spring(dampingRatio = Spring.DampingRatioNoBouncy))
                        }
                        delay(PASSAGE_HINT_BOB_EVERY_MS)
                    }
                }
            } finally {
                // Cancelled mid-bob, the ▾ would stay where it was.
                withContext(NonCancellable) { nudge.snapTo(0f) }
                tooltip.dismiss()
            }
        }
        TooltipBox(
            // Shown only by the effect above: no long press or hover of its own.
            enableUserInput = false,
            positionProvider = TooltipDefaults.rememberTooltipPositionProvider(TooltipAnchorPosition.Below),
            tooltip = { PlainTooltip { Text("Toque para escolher o livro") } },
            state = tooltip,
        ) {
            Column(
                Modifier
                    // The text on Material's title keyline; the ripple around it.
                    .offset(x = (-8).dp)
                    .clip(MaterialTheme.shapes.small)
                    .clickable(enabled = enabled, role = Role.Button) { chrome.endPassageHint(); chrome.send("passage") }
                    .clearAndSetSemantics {
                        contentDescription = name
                        role = Role.Button
                        onClick(label = "Escolher livro e capítulo") { chrome.endPassageHint(); chrome.send("passage"); true }
                        // Said when it changes (an arrow, a swipe), as iOS announces it.
                        liveRegion = LiveRegionMode.Polite
                    }
                    // Android's touch target, however short the text.
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.Center,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        label,
                        // Scaled in px: in sp, Android's nonlinear text scaling
                        // enlarges a smaller size by more, and it overflowed.
                        style = style.copy(fontSize = with(LocalDensity.current) { (style.fontSize.toPx() * fitted.scale).toSp() }),
                        maxLines = 1,
                        // Wrapping at its space, "Sl 104" showed "Sl".
                        softWrap = false,
                        // Cut only as a last resort: a passage from the front, as
                        // the chapter's number is what matters; a name ("Índice")
                        // at its end.
                        overflow = when {
                            fitted.fits -> TextOverflow.Clip
                            label.any { it.isDigit() } -> TextOverflow.StartEllipsis
                            else -> TextOverflow.Ellipsis
                        },
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (fitted.caret) {
                        Icon(
                            painterResource(R.drawable.ic_arrow_drop_down),
                            contentDescription = null,
                            modifier = Modifier.graphicsLayer { translationY = nudge.value.dp.toPx() },
                        )
                    }
                }
                if (showSubtitle) {
                    state.subtitle?.let { subtitle ->
                        AnimatedContent(subtitle, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "section") {
                            Text(
                                it,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * The passage as the title shows it: which of its labels ([index], longest
 * first), at what share of the style's size, whether the ▾ has room beside
 * it, and whether it fits uncut.
 */
internal data class FittedPassage(val index: Int, val scale: Float, val caret: Boolean, val fits: Boolean)

/**
 * "Deuteronómio 3", or, where that doesn't fit, the longest of its shorter
 * forms that does ("Dt 3"). Without room even then (large system text), the
 * shortest shrinks, down to [minScale], keeping the ▾ that says it opens the
 * picker; then the ▾ makes way for the longest label that fits whole, then
 * for the shortest shrunk, and only after that is the label cut, unless it
 * ends in a number ([numbered]): then it shrinks as far as it must. At the
 * default text size nothing shrinks ([minScale] 1), so that is the longest
 * label with the ▾, else the longest without it, else cut.
 * [widths] at full size and the room [withCaret] and [bare], in px.
 */
internal fun fitPassage(widths: List<Int>, withCaret: Int, bare: Int, minScale: Float, numbered: Boolean = false): FittedPassage {
    val full = widths.indexOfFirst { it <= withCaret }
    if (full >= 0) return FittedPassage(full, scale = 1f, caret = true, fits = true)
    val shortest = widths.lastIndex
    // In hundredths, rounded down, so that it surely fits; null below minScale.
    fun shrunk(room: Int): Float? {
        val exact = room.toFloat() / widths[shortest]
        return if (exact >= minScale) minOf(1f, maxOf(minScale, floor(exact * 100f) / 100f)) else null
    }
    shrunk(withCaret)?.let { return FittedPassage(shortest, it, caret = true, fits = true) }
    val whole = widths.indexOfFirst { it <= bare }
    if (whole >= 0) return FittedPassage(whole, scale = 1f, caret = false, fits = true)
    shrunk(bare)?.let { return FittedPassage(shortest, it, caret = false, fits = true) }
    if (numbered) return FittedPassage(shortest, floor(bare * 100f / widths[shortest]) / 100f, caret = false, fits = true)
    return FittedPassage(shortest, minScale, caret = false, fits = false)
}

@Composable
private fun fittedPassage(labels: List<String>, style: TextStyle, width: Dp): FittedPassage {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    // The button's padding, and with the ▾ its 24 dp, each rounded to pixels
    // as the layout rounds them: rounded together, they promised 2 px more.
    val bare = with(density) { width.roundToPx() - 2 * 8.dp.roundToPx() }
    val withCaret = with(density) { bare - 24.dp.roundToPx() }
    return remember(labels, bare, style, density) {
        val widths = labels.map { measurer.measure(it, style, maxLines = 1).size.width }
        // Never smaller than the title at the system's default text size.
        val unscaled = with(Density(density.density)) { style.fontSize.toPx() }
        val minScale = minOf(1f, unscaled / with(density) { style.fontSize.toPx() })
        fitPassage(widths, withCaret, bare, minScale, numbered = labels.last().any { it.isDigit() })
    }
}

/**
 * How far through the chapter the reader is, a line under the top bar on a
 * faint track, so it reads as a gauge rather than something loading. It
 * stays, under the status bar, while the bar is away. The web reads the
 * position at most 20 times a second: the line glides between readings,
 * picking up each one where the last left it moving, rather than stepping.
 * Read as it is drawn: a scroll only redraws the line.
 */
@Composable
private fun ReadingProgress(progress: () -> Float) {
    val shown = remember { Animatable(progress()) }
    LaunchedEffect(Unit) {
        snapshotFlow(progress).collectLatest { shown.animateTo(it, PROGRESS_GLIDE) }
    }
    LinearProgressIndicator(
        progress = { shown.value },
        modifier = Modifier
            .fillMaxWidth()
            .height(3.dp)
            .clearAndSetSemantics {},
        trackColor = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        gapSize = 0.dp,
        drawStopIndicator = {},
    )
}

/** Critically damped: the line never runs past where the text is. */
private val PROGRESS_GLIDE = spring<Float>(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMediumLow)

/**
 * ‹ and › in the bottom corners, set in from the edges where the back gesture
 * starts. In pages, they turn the page; at either end, the chapter.
 */
@Composable
private fun ChapterArrows(chrome: ChromeController, state: ChromeState, enabled: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp)) {
        if (state.canGoPrevious) {
            ChapterButton(R.drawable.ic_chevron_left, chapterArrowLabel(state, next = false), enabled) {
                chrome.send("previous")
            }
        }
        Spacer(Modifier.weight(1f))
        if (state.canGoNext) {
            ChapterButton(R.drawable.ic_chevron_right, chapterArrowLabel(state, next = true), enabled) {
                chrome.send("next")
            }
        }
    }
}

/**
 * A floating button, Material's standard 56 dp, in the +365 card's colour
 * (owner: the arrows, the tucked pill and the card one colour). Its corners tighten as
 * it is pressed and spring back (Material 3 Expressive), so a tap is seen to
 * land.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ChapterButton(@DrawableRes icon: Int, label: String, enabled: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val corner by animateDpAsState(
        if (pressed) 8.dp else 16.dp,
        MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "press",
    )
    TooltipBox(
        positionProvider = TooltipDefaults.rememberTooltipPositionProvider(TooltipAnchorPosition.Above),
        tooltip = { PlainTooltip { Text(label) } },
        state = rememberTooltipState(),
    ) {
        FloatingActionButton(
            onClick = { if (enabled) onClick() },
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface,
            shape = RoundedCornerShape(corner),
            elevation = FloatingActionButtonDefaults.loweredElevation(),
            interactionSource = interaction,
        ) {
            Icon(painterResource(icon), contentDescription = label)
        }
    }
}

/** Marcadores: the chapter's ribbon, in its colour, when it has one. */
@Composable
private fun BookmarksButton(chrome: ChromeController, state: ChromeState, enabled: Boolean) {
    val ribbon = ribbonColor(state.bookmarkColor)
    BarButton(
        icon = if (ribbon != null) R.drawable.ic_bookmark_filled else R.drawable.ic_bookmark,
        label = "Marcadores",
        enabled = enabled,
        tint = ribbon,
        stateDescription = state.bookmarkName?.let { "marcador $it neste capítulo" },
    ) { chrome.send("bookmarks") }
}

/**
 * ⋮: what to do with the reading, then the app's help and legal pages, and
 * the version's small print: the web header's menu, but Marcadores and the
 * text settings, which have buttons of their own.
 */
@Composable
private fun MoreMenu(chrome: ChromeController, state: ChromeState, enabled: Boolean, shown: Set<BarAction>) {
    var open by remember { mutableStateOf(false) }
    Box {
        // The +365 button's dot, when the button itself is in here (a portrait phone with audio).
        val dot = moreMenuDot(state, shown)
        BarButton(R.drawable.ic_more_vert, if (dot) "Mais opções, +365 por ler hoje" else "Mais opções", enabled, dot = dot) { open = true }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            fun choose(action: String) {
                open = false
                chrome.send(action)
            }
            // Exactly what the bar had no room for, in the bar's order of priority.
            val wanted = barActionsWanted(state)
            if (BarAction.Search in wanted && BarAction.Search !in shown) {
                MenuItem("Pesquisar", R.drawable.ic_search) { choose("search") }
            }
            if (BarAction.Bookmarks in wanted && BarAction.Bookmarks !in shown) {
                MenuItem("Marcadores", R.drawable.ic_bookmark) { choose("bookmarks") }
            }
            if (BarAction.Listen in wanted && BarAction.Listen !in shown) {
                MenuItem(listenLabel(state.listening), R.drawable.ic_headphones) { choose("listen") }
            }
            if (BarAction.Podcast !in shown) {
                val standing = if (state.podcastUpToDate) "Leituras em dia" else "Por ler hoje".takeIf { state.podcastBadge }
                MenuItem("+365: ler um pouco por dia", R.drawable.ic_mais365_star, supporting = standing, glow = state.podcastUpToDate) { choose("plan") }
            }
            if (BarAction.Appearance in wanted && BarAction.Appearance !in shown) {
                MenuItem("Texto e aparência", R.drawable.ic_format_size) {
                    open = false
                    chrome.present(Sheet.Appearance)
                }
            }
            // Menu-only. A page that can't have auto-scroll at all (the pastoral index) leaves it
            // out; a chapter in pages shows it disabled.
            if (state.autoScrollAvailable || state.viewMode != null) {
                MenuItem("Deslocamento automático", R.drawable.ic_arrow_circle_down, autoScrollEnabled(state),
                    checked = state.autoScrollVisible) { choose("auto-scroll") }
            }
            if (state.canShare) MenuItem("Partilhar", R.drawable.ic_share) { choose("share") }
            MenuItem("As minhas notas", R.drawable.ic_notes) { choose("my-notes") }
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
            MenuItem("Como usar a app", R.drawable.ic_help) { choose("help") }
            MenuItem("Sobre a Bíblia", R.drawable.ic_info) { choose("about") }
            if (state.canReport) MenuItem("Reportar erro", R.drawable.ic_report_problem) { choose("report") }
            MenuItem("Política de Privacidade", R.drawable.ic_privacy_tip) { choose("privacy") }
            versionLine(state.buildVersion)?.let { version ->
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                Text(
                    version,
                    Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
fun MenuItem(
    label: String,
    @DrawableRes icon: Int,
    enabled: Boolean = true,
    checked: Boolean = false,
    /** A second, smaller line under [label] («Por ler hoje», as iOS's menu says it). */
    supporting: String? = null,
    /** The +365 star's glow behind the icon. */
    glow: Boolean = false,
    onClick: () -> Unit,
) {
    DropdownMenuItem(
        text = {
            if (supporting == null) {
                Text(label)
            } else {
                Column {
                    Text(label)
                    Text(supporting, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        onClick = onClick,
        enabled = enabled,
        leadingIcon = {
            Icon(
                painterResource(if (glow) starLitIcon(icon, LocalDarkTheme.current) else icon),
                contentDescription = null,
                modifier = if (glow) Modifier.starGlow() else Modifier,
                tint = if (glow) starLitColor(LocalDarkTheme.current) else LocalContentColor.current,
            )
        },
        trailingIcon = if (checked) {
            { Icon(painterResource(R.drawable.ic_check), contentDescription = "Ativo") }
        } else {
            null
        },
    )
}

/**
 * "1.2.3 · 20261016-120000Z": the release CI sets from the release tag, then
 * when the web bundle was compiled.
 */
@Composable
private fun versionLine(buildVersion: String?): String? {
    val context = LocalContext.current
    val release = remember {
        try {
            context.packageManager.getPackageInfo(context.packageName, 0).versionName
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
    }
    return listOfNotNull(release, buildVersion).filter { it.isNotEmpty() }
        .takeIf { it.isNotEmpty() }?.joinToString(" · ")
}

// MARK: - Page

/**
 * A plain page: Back, its title, and search. The bar keeps the page's colour,
 * so once the rows scroll under it a hairline marks its edge (a chapter has
 * its progress line).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PageBar(chrome: ChromeController, state: ChromeState, barColor: Color) {
    val enabled = !state.inert
    // Under a web dialog's backdrop, which the bar sits above (the +365 reminder).
    Box(Modifier.scrim(backdropScrim(state.inert))) {
        TopAppBar(
            modifier = Modifier.inert(state.inert),
            navigationIcon = { BarButton(R.drawable.ic_arrow_back, "Voltar", enabled) { chrome.send("back") } },
            title = { Text(state.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            actions = {
                if (state.search) BarButton(R.drawable.ic_search, "Pesquisar", enabled) { chrome.send("search") }
                // The page's daily reminder (the +365 plan): ringing while it is on.
                state.reminder?.let { on ->
                    BarButton(
                        if (on) R.drawable.ic_notifications_active else R.drawable.ic_notifications_off,
                        "Notificações",
                        enabled,
                    ) { chrome.send("reminder") }
                }
            },
            colors = barColors(barColor),
        )
        if (state.scrolled) HorizontalDivider(Modifier.align(Alignment.BottomCenter), color = MaterialTheme.colorScheme.outlineVariant)
    }
}

/** The reader bar's buttons that can go to ⋮ when the width runs short, in order of priority (⋮ itself always stays). */
internal enum class BarAction { Search, Bookmarks, Listen, Podcast, Appearance }

/** Room the passage title keeps, and an action button's width (M3: 48 dp). */
private const val TITLE_MIN_DP = 200
private const val ACTION_DP = 48

/** The +365 button's spoken label; today's episode unread, or all read up to it, is said too. */
internal fun podcastLabel(badge: Boolean, upToDate: Boolean = false) = "+365: ler um pouco por dia" + when {
    upToDate -> ", leituras em dia"
    badge -> ", por ler hoje"
    else -> ""
}

/** ⋮ wears the +365 badge's dot while the +365 button, which would, is in its menu. */
internal fun moreMenuDot(state: ChromeState, shown: Set<BarAction>): Boolean = state.podcastBadge && BarAction.Podcast !in shown

/** Auto-scroll can be switched on only where the page has it and no audio player is on (as on iOS). */
internal fun autoScrollEnabled(state: ChromeState): Boolean =
    state.autoScrollAvailable && !state.listening && state.podcast == null

/** What this page offers as bar buttons, most important first. */
internal fun barActionsWanted(state: ChromeState): List<BarAction> = listOfNotNull(
    BarAction.Search.takeIf { state.search },
    BarAction.Bookmarks,
    BarAction.Listen.takeIf { state.listenAvailable },
    BarAction.Podcast.takeIf { state.podcastButton },
    BarAction.Appearance,
)

/**
 * The buttons the bar shows at [widthDp]: as many as fit beside the title and ⋮, most important first;
 * the rest go into ⋮ (owner).
 */
internal fun barActionsShown(state: ChromeState, widthDp: Int): Set<BarAction> {
    // The bar's 16 dp of padding and ⋮'s own button out of what's left.
    val room = ((widthDp - 16 - TITLE_MIN_DP) / ACTION_DP - 1).coerceAtLeast(0)
    return barActionsWanted(state).take(room).toSet()
}
