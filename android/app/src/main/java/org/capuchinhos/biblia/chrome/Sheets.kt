package org.capuchinhos.biblia.chrome

import android.content.ActivityNotFoundException
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.capuchinhos.biblia.R

@Composable
fun SheetHost(chrome: ChromeController, sheet: Sheet) {
    when (sheet) {
        is Sheet.Appearance -> AppearanceSheet(chrome, sheet)
        is Sheet.Picker -> PassagePickerDialog(chrome, sheet)
        is Sheet.Bookmarks -> BookmarksSheet(chrome, sheet)
        is Sheet.Notes -> NotesSheet(chrome, sheet)
        is Sheet.Footnotes -> FootnotesSheet(chrome, sheet)
        is Sheet.Note -> NoteSheet(chrome, sheet)
        is Sheet.Report -> ReportDialog(chrome, sheet)
        is Sheet.Onboarding -> OnboardingDialog(chrome, sheet)
    }
}

/**
 * Closes a sheet once: what a tap chose is sent, the sheet slides away, then
 * the controller hears it's gone. A second tap while it slides does nothing,
 * so a passage or a link isn't opened twice.
 */
@OptIn(ExperimentalMaterial3Api::class)
private class SheetCloser(
    private val scope: CoroutineScope,
    private val state: SheetState,
    private val chrome: ChromeController,
    private val sheet: Sheet,
) {
    private var closing = false

    fun close(then: () -> Unit = {}) {
        if (closing) return
        closing = true
        chrome.closing(sheet)
        then()
        scope.launch { state.hide() }.invokeOnCompletion { chrome.dismissed(sheet) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun rememberSheetCloser(chrome: ChromeController, sheet: Sheet, state: SheetState): SheetCloser {
    val scope = rememberCoroutineScope()
    return remember(sheet) { SheetCloser(scope, state, chrome, sheet) }
}

/**
 * A modal sheet. Material pads its content for the system bars already
 * (safeDrawing, top and bottom). [scrim] dims the page behind it; the text
 * settings' sheet clears it, so the page shows its real size and theme.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ChromeSheet(
    chrome: ChromeController,
    sheet: Sheet,
    state: SheetState,
    scrim: Color = BottomSheetDefaults.ScrimColor,
    modifier: Modifier = Modifier,
    maxWidth: Dp = BottomSheetDefaults.SheetMaxWidth,
    handle: Boolean = true,
    content: @Composable () -> Unit,
) {
    // On its way out, however it was closed: a sheet asked for now waits for it.
    LaunchedEffect(state) {
        snapshotFlow { state.currentValue != SheetValue.Hidden && state.targetValue == SheetValue.Hidden }
            .collect { leaving -> if (leaving) chrome.closing(sheet) else chrome.reopened(sheet) }
    }
    ModalBottomSheet(
        onDismissRequest = { chrome.dismissed(sheet) },
        sheetState = state,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
        scrimColor = scrim,
        modifier = modifier,
        sheetMaxWidth = maxWidth,
        dragHandle = if (handle) { { BottomSheetDefaults.DragHandle() } } else null,
    ) {
        content()
    }
}

/**
 * A sheet's title with ✕ at its end, between them any [actions]. Dragging
 * the handle down or tapping above closes it too, but not everyone can drag
 * (switch users) or sees the page above as a way out.
 */
@Composable
private fun SheetTitleRow(
    text: String,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    actions: @Composable () -> Unit = {},
) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        // The actions go under the title where both don't fit a line: beside
        // it at large text, Editar broke "Marcadores" mid-word.
        FlowRow(
            Modifier.weight(1f),
            horizontalArrangement = Arrangement.SpaceBetween,
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            SheetTitle(text)
            actions()
        }
        BarButton(R.drawable.ic_close, "Fechar", onClick = onClose)
    }
}

/** Two lines at most: "Segundo Livro das Crónicas" at large text sizes. */
@Composable
private fun SheetTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier.semantics { heading() },
        style = MaterialTheme.typography.titleLarge,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
    )
}

// MARK: - Texto e aparência

/**
 * Text size, theme, and pages or scrolling, as Play Books' display options.
 * It stays open as people tap: the page changes behind it, and the sheet
 * itself takes the theme. On a short screen it's [compactTextSheet], so
 * that some of the page still shows above it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppearanceSheet(chrome: ChromeController, sheet: Sheet) {
    val state = chrome.state
    val sheetState = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    val closer = rememberSheetCloser(chrome, sheet, sheetState)
    val density = LocalDensity.current
    val window = LocalWindowInfo.current.containerSize
    val (windowWidth, windowHeight) = with(density) { window.width.toDp().value to window.height.toDp().value }
    val compact = compactTextSheet(windowHeight)
    // Sideways, against the right edge (where the player docks too), so the text on the left shows its new size.
    val side = sideTextSheetWidth(windowWidth, windowHeight)
    val right = with(density) { WindowInsets.safeDrawing.getRight(this, LayoutDirection.Ltr).toDp() }
    val shift = side?.let { ((windowWidth - it) / 2).dp - right } ?: 0.dp
    // Under the status bar, whatever its rows: they scroll beneath the title (the handle takes 48 dp above them).
    val room = with(density) {
        (window.height - WindowInsets.statusBars.getTop(this) - WindowInsets.navigationBars.getBottom(this)).toDp()
    } - 48.dp
    ChromeSheet(
        chrome, sheet, sheetState, scrim = Color.Transparent,
        modifier = Modifier.offset(x = shift),
        maxWidth = side?.dp ?: BottomSheetDefaults.SheetMaxWidth,
    ) {
        Column(
            Modifier
                .heightIn(max = room)
                .padding(start = 24.dp, end = 12.dp, bottom = if (compact) 16.dp else 24.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SheetTitleRow("Texto e aparência", onClose = { closer.close() }, Modifier.padding(bottom = 8.dp))
            // A phone on its side is shorter than the sheet: under the
            // title, it scrolls, rather than squeezing Tema and losing Leitura.
            Column(
                Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState())
                    .padding(end = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
            TextSizeControls(chrome, state.textSize, compact)
            ConnectedChoices(
                name = "Tema",
                options = listOf(
                    Choice("system", "Automático", R.drawable.ic_brightness_auto),
                    Choice("light", "Claro", R.drawable.ic_light_mode),
                    Choice("dark", "Escuro", R.drawable.ic_dark_mode),
                ),
                selected = state.themeMode,
                compact = compact,
            ) { chrome.send("theme-$it") }
            state.viewMode?.let { viewMode ->
                ConnectedChoices(
                    name = "Leitura",
                    options = listOf(
                        Choice("paged", "Página a página", R.drawable.ic_auto_stories),
                        Choice("scrolling", "Texto contínuo", R.drawable.ic_article),
                    ),
                    selected = viewMode,
                    compact = compact,
                ) { if (it != viewMode) chrome.send("view-mode") }
            }
            state.raggedText?.let { ragged ->
                val current = if (ragged) "ragged" else "justified"
                ConnectedChoices(
                    name = "Alinhamento",
                    options = listOf(
                        Choice("justified", "Justificado", R.drawable.ic_format_align_justify),
                        Choice("ragged", "À esquerda", R.drawable.ic_format_align_left),
                    ),
                    selected = current,
                    compact = compact,
                ) { if (it != current) chrome.send("text-align") }
            }
            state.readingFont?.let { font ->
                ConnectedChoices(
                    name = "Tipo de letra",
                    options = listOf(
                        Choice("literata", "Literata", R.drawable.ic_font_literata),
                        Choice("atkinson", "Atkinson", R.drawable.ic_font_atkinson),
                        Choice("opendyslexic", "OpenDyslexic", R.drawable.ic_font_opendyslexic),
                    ),
                    selected = font,
                    compact = compact,
                ) { chrome.send("reading-font-$it") }
            }
            state.textSpacing?.let { spacing ->
                ConnectedChoices(
                    name = "Espaçamento",
                    options = listOf(
                        Choice("normal", "Normal", R.drawable.ic_format_align_justify),
                        Choice("wide", "Amplo", R.drawable.ic_spacing_wide),
                        Choice("wider", "Muito amplo", R.drawable.ic_spacing_wider),
                    ),
                    selected = spacing,
                    compact = compact,
                ) { chrome.send("text-spacing-$it") }
            }
            }
        }
    }
}

/**
 * "Tamanho do texto: 120 %", Repor, and − and + in steps of 10, off at
 * either end of the range. Buttons rather than a slider: dragging is hard
 * with a tremor, and a switch can't drag.
 */
@Composable
private fun TextSizeControls(chrome: ChromeController, size: TextSize?, compact: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            if (size != null) "Tamanho do texto: ${size.percent} %" else "Tamanho do texto",
            Modifier
                .weight(1f)
                .padding(top = 8.dp)
                .semantics {
                    heading()
                    // Said as − or + changes it.
                    liveRegion = LiveRegionMode.Polite
                },
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (size != null) {
            TextButton(onClick = { chrome.send("font-reset") }, enabled = size.canReset) { Text("Repor") }
        }
    }
    ConnectedButtons(
        listOf(
            Choice("font-decrease", "Diminuir texto", R.drawable.ic_text_decrease, enabled = size?.canDecrease ?: true),
            Choice("font-increase", "Aumentar texto", R.drawable.ic_text_increase, enabled = size?.canIncrease ?: true),
        ),
        compact = compact,
    ) { chrome.sendStep(it, TextSize.STEP) }
}

/**
 * Below this height (dp, the whole window) the full text sheet leaves no text
 * above it to watch change: any phone. A tablet on its side is under it too:
 * at 1280 × 800 the full sheet's last row was cut off.
 */
private const val COMPACT_TEXT_SHEET_BELOW = 1000f

/** The text sheet's width (dp) in a window wider than tall, docked right; null upright (Material's centred sheet). */
internal fun sideTextSheetWidth(windowWidth: Float, windowHeight: Float): Float? =
    if (windowWidth > windowHeight) minOf(400f, windowWidth / 2) else null

/** Whether a window this tall (dp) gets the compact text sheet. */
internal fun compactTextSheet(windowHeight: Float): Boolean = windowHeight < COMPACT_TEXT_SHEET_BELOW

/**
 * Whether a label this wide fits beside its icon in a button this wide
 * (both in px, [icon] with its gap, [padding] each side).
 */
internal fun fitsBesideIcon(buttonWidth: Float, labelWidth: Float, icon: Float, padding: Float): Boolean =
    labelWidth + icon + 2 * padding <= buttonWidth

/**
 * How a row's buttons lay out: compact, the icon beside the label where every
 * label of the row fits (at [BESIDE_MIN_FONT] at least), else above it; one
 * button a line, its label wrapping, where a label doesn't fit above its icon
 * either (large system text, at 200 % "Automático" lost its end); and how
 * tall they are.
 */
private data class ChoiceLayout(val arrangement: ChoiceArrangement, val minHeight: Dp, val padding: PaddingValues) {
    val beside get() = arrangement != ChoiceArrangement.Above
    val stacked get() = arrangement == ChoiceArrangement.Stacked
}

internal enum class ChoiceArrangement { Beside, Above, Stacked }

/**
 * Beside where compact and every label fits [buttonWidth] beside its icon
 * ([besideWidths]); else above it where every label fits on one line
 * ([aboveWidths]); else stacked. All in px.
 */
internal fun choiceArrangement(
    compact: Boolean,
    buttonWidth: Float,
    besideWidths: List<Float>,
    aboveWidths: List<Float>,
    icon: Float,
    padding: Float,
): ChoiceArrangement = when {
    compact && besideWidths.all { fitsBesideIcon(buttonWidth, it, icon, padding) } -> ChoiceArrangement.Beside
    aboveWidths.all { fitsBesideIcon(buttonWidth, it, icon = 0f, padding) } -> ChoiceArrangement.Above
    else -> ChoiceArrangement.Stacked
}

private val BESIDE_MIN_FONT = 12.sp
private val ABOVE_MIN_FONT = 10.sp
private val BESIDE_ICON = 18.dp
private val BESIDE_GAP = 6.dp
private val CHOICE_PADDING = 8.dp

@Composable
private fun rememberChoiceLayout(options: List<Choice>, compact: Boolean, rowWidth: Dp): ChoiceLayout {
    val measurer = rememberTextMeasurer()
    val style = MaterialTheme.typography.labelLarge
    val density = LocalDensity.current
    val arrangement = remember(options, compact, rowWidth, style, density) {
        val gaps = ButtonGroupDefaults.ConnectedSpaceBetween * (options.size - 1)
        // At the smallest size autoSize may take: in sp, so with the system's text scale.
        fun widths(size: TextUnit) = options.map {
            measurer.measure(it.label, style.copy(fontSize = size), maxLines = 1).size.width.toFloat()
        }
        with(density) {
            choiceArrangement(
                compact = compact,
                buttonWidth = ((rowWidth - gaps) / options.size).toPx(),
                besideWidths = if (compact) widths(BESIDE_MIN_FONT) else emptyList(),
                aboveWidths = widths(ABOVE_MIN_FONT),
                icon = (BESIDE_ICON + BESIDE_GAP).toPx(),
                padding = CHOICE_PADDING.toPx(),
            )
        }
    }
    return when {
        // No taller: six rows have to fit a phone, with some page above them.
        arrangement == ChoiceArrangement.Above ->
            ChoiceLayout(arrangement, minHeight = 56.dp, PaddingValues(horizontal = CHOICE_PADDING, vertical = 6.dp))
        arrangement == ChoiceArrangement.Beside ->
            ChoiceLayout(arrangement, minHeight = 48.dp, PaddingValues(horizontal = CHOICE_PADDING, vertical = 8.dp))
        else -> ChoiceLayout(arrangement, minHeight = 48.dp, PaddingValues(horizontal = 16.dp, vertical = 8.dp))
    }
}

/** The group's buttons side by side, or one a line when [stacked]; [content] gets each button's modifier. */
@Composable
private fun ChoiceGroup(stacked: Boolean, modifier: Modifier = Modifier, content: @Composable (Modifier) -> Unit) {
    if (stacked) {
        // As close as side by side: the group's gap to the next is wider.
        Column(
            modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
        ) { content(Modifier.fillMaxWidth()) }
    } else {
        Row(
            modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
        ) { content(Modifier.weight(1f)) }
    }
}

@Composable
private fun Caption(text: String) {
    Text(
        text,
        Modifier.padding(top = 8.dp).semantics { heading() },
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

private data class Choice(
    val value: String,
    val label: String,
    @param:DrawableRes val icon: Int,
    val enabled: Boolean = true,
)

/**
 * Choices side by side in a connected group, the icon above the label (or
 * beside it, [rememberChoiceLayout]): one is checked, as radio buttons.
 * Unchecked ones are drawn on the brightest container, so they still read
 * as buttons on the sheet. Compact, [name] is only said (TalkBack): on
 * screen the icons say what the row is of.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ConnectedChoices(name: String, options: List<Choice>, selected: String, compact: Boolean, onChoose: (String) -> Unit) {
    if (!compact) Caption(name)
    val spoken = if (compact) Modifier.semantics { contentDescription = name; heading() } else Modifier
    BoxWithConstraints {
        val layout = rememberChoiceLayout(options, compact, maxWidth)
        ChoiceGroup(layout.stacked, spoken.selectableGroup()) { item ->
            options.forEachIndexed { index, choice ->
                ToggleButton(
                    checked = choice.value == selected,
                    onCheckedChange = { onChoose(choice.value) },
                    modifier = item
                        .heightIn(min = layout.minHeight)
                        .semantics { role = Role.RadioButton },
                    shapes = when {
                        layout.stacked -> ToggleButtonDefaults.shapesFor(ButtonDefaults.MinHeight)
                        index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        index == options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    },
                    colors = ToggleButtonDefaults.colors(
                        containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    ),
                    contentPadding = layout.padding,
                ) { ChoiceLabel(choice, layout) }
            }
        }
    }
}

/**
 * Actions side by side, shaped as the choices' group but plain buttons:
 * pressing one doesn't check it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ConnectedButtons(options: List<Choice>, compact: Boolean, onPress: (String) -> Unit) {
    BoxWithConstraints {
        val layout = rememberChoiceLayout(options, compact, maxWidth)
        ChoiceGroup(layout.stacked) { item ->
            options.forEachIndexed { index, choice ->
                FilledTonalButton(
                    onClick = { onPress(choice.value) },
                    enabled = choice.enabled,
                    modifier = item.heightIn(min = layout.minHeight),
                    shape = when {
                        layout.stacked -> ButtonDefaults.shape
                        index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShape
                        else -> ButtonGroupDefaults.connectedTrailingButtonShape
                    },
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                        contentColor = MaterialTheme.colorScheme.onSurface,
                    ),
                    contentPadding = layout.padding,
                ) { ChoiceLabel(choice, layout) }
            }
        }
    }
}

@Composable
private fun ChoiceLabel(choice: Choice, layout: ChoiceLayout) {
    if (layout.beside) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(painterResource(choice.icon), contentDescription = null, Modifier.size(if (layout.stacked) 24.dp else BESIDE_ICON))
            Spacer(Modifier.width(BESIDE_GAP))
            // Stacked, the label has the sheet's width, and wraps between
            // words rather than shrinking.
            Text(
                choice.label,
                style = MaterialTheme.typography.labelLarge,
                maxLines = if (layout.stacked) Int.MAX_VALUE else 1,
                autoSize = if (layout.stacked) null else TextAutoSize.StepBased(minFontSize = BESIDE_MIN_FONT, maxFontSize = 14.sp),
            )
        }
        return
    }
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(painterResource(choice.icon), contentDescription = null)
        Spacer(Modifier.height(4.dp))
        Text(
            choice.label,
            style = MaterialTheme.typography.labelLarge,
            textAlign = TextAlign.Center,
            maxLines = 1,
            autoSize = TextAutoSize.StepBased(minFontSize = ABOVE_MIN_FONT, maxFontSize = 14.sp),
        )
    }
}

// MARK: - Bookmarks

/** What the ribbons do now, under them: to mark, to go back, to take off. */
internal fun bookmarksHint(state: BookmarksSheetState, editing: Boolean): String {
    val anyUsed = state.ribbons.any { it.label != null }
    return when {
        editing -> "Toque numa fita para a retirar."
        !state.canMark && anyUsed -> "Esta página não se pode marcar. Toque numa fita com nome para abrir essa passagem."
        !state.canMark -> "Esta página não se pode marcar."
        state.ribbons.any { it.current } ->
            "${state.currentLabel} está marcado. Toque noutra fita livre para mudar a cor."
        anyUsed -> "Toque numa fita com nome para voltar a essa passagem, ou numa fita livre para marcar ${state.currentLabel}."
        else -> "Escolha uma cor para marcar ${state.currentLabel}. Para voltar, abra Marcadores e toque nessa fita."
    }
}

/**
 * Eight ribbons in a grid, like the web panel. A free ribbon marks the
 * chapter being read; a used one opens its passage. Above them, a row moves
 * the ribbon the reader read on from to this chapter. Editar shows remove
 * badges; a long press offers Abrir, Mover and Remover.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BookmarksSheet(chrome: ChromeController, sheet: Sheet.Bookmarks) {
    val state = sheet.state
    val sheetState = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    val closer = rememberSheetCloser(chrome, sheet, sheetState)
    val anyUsed = state.ribbons.any { it.label != null }
    var editing by remember { mutableStateOf(false) }
    if (!anyUsed) editing = false
    val marked = state.ribbons.any { it.current }

    ChromeSheet(chrome, sheet, sheetState) {
        Column(Modifier.padding(start = 16.dp, end = 4.dp, bottom = 24.dp)) {
            SheetTitleRow("Marcadores", onClose = { closer.close() }, Modifier.padding(start = 8.dp)) {
                // A shape, not bare text: it reads as a button. Always laid out,
                // unseen until a ribbon is placed: its row's height (and the
                // wrap at large text) is the sheet's from the start, or the
                // colours move under the finger that placed the first.
                FilledTonalButton(
                    onClick = { editing = !editing },
                    enabled = anyUsed,
                    modifier = if (anyUsed) Modifier else Modifier.alpha(0f).clearAndSetSemantics {},
                ) {
                    Text(if (editing) "Concluído" else "Editar")
                }
            }
            // Scrolls under the title on a phone on its side, as the text
            // settings do.
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(end = 12.dp)) {
            Spacer(Modifier.height(8.dp))
            val move = state.move
            if (move != null && !editing) {
                MoveRow(move, state.currentLabel) {
                    chrome.sendWithColor(if (move.done) "bookmark-undo" else "bookmark-move", move.color)
                }
                Spacer(Modifier.height(12.dp))
            }
            BoxWithConstraints {
                val columns = rememberRibbonColumns(state.ribbons, maxWidth)
                Column {
                    state.ribbons.chunked(columns).forEach { row ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), horizontalArrangement = Arrangement.spacedBy(RIBBON_GAP)) {
                            row.forEach { ribbon ->
                                Box(Modifier.weight(1f)) {
                                    RibbonTile(ribbon, state.currentLabel, marked, editing, state.canMark, onOpen = {
                                        closer.close { chrome.sendWithColor("bookmark-open", ribbon.color) }
                                    }) { action -> chrome.sendWithColor(action, ribbon.color) }
                                }
                            }
                        }
                    }
                }
            }
            Text(
                bookmarksHint(state, editing),
                // Said as it changes: a ribbon set, moved or taken off, as
                // iOS announces them.
                Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, start = 8.dp, end = 8.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodySmall.copy(lineBreak = LineBreak.Heading),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            }
        }
    }
}

/** "Mover para Mateus 7", under it "O marcador vermelho está em Mateus 5"; once moved, "Desfazer". */
@Composable
private fun MoveRow(move: BookmarksSheetState.Move, currentLabel: String, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHighest,
        modifier = Modifier.fillMaxWidth().semantics {
            contentDescription = if (move.done) {
                "Desfazer. O marcador ${move.name} volta a ${move.from}"
            } else {
                "Mover o marcador ${move.name} para $currentLabel. Está em ${move.from}"
            }
        },
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painterResource(if (move.done) R.drawable.ic_undo else R.drawable.ic_bookmark_filled),
                contentDescription = null,
                tint = if (move.done) MaterialTheme.colorScheme.onSurface else ribbonColor(move.color) ?: Color.Unspecified,
                modifier = Modifier.size(28.dp),
            )
            Column(Modifier.padding(start = 16.dp)) {
                Text(
                    if (move.done) "Desfazer" else "Mover para $currentLabel",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    if (move.done) "O marcador ${move.name} volta a ${move.from}." else "O marcador ${move.name} está em ${move.from}.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/**
 * A ribbon tile's height: 84 dp, or the 32 dp icon, the label's line (scaled
 * with the text size, which autoSize doesn't shrink) and the paddings
 * around them when that is taller.
 */
fun ribbonTileMinHeight(labelLineHeight: Dp): Dp = maxOf(84.dp, 32.dp + 6.dp + labelLineHeight + 16.dp)

private val RIBBON_GAP = 10.dp
private val RIBBON_PADDING = 4.dp
private val RIBBON_MIN_FONT = 9.sp

/**
 * Four ribbons a row, or two where a label wouldn't fit a quarter of the row
 * even at its smallest (large system text: "Verm", "Laranj"). The name is
 * what tells the ribbons apart without their colour. All in px.
 */
internal fun ribbonColumns(rowWidth: Float, widestLabel: Float, gap: Float, padding: Float): Int =
    if ((rowWidth - 3 * gap) / 4 - 2 * padding >= widestLabel) 4 else 2

@Composable
private fun rememberRibbonColumns(ribbons: List<BookmarksSheetState.Ribbon>, rowWidth: Dp): Int {
    val measurer = rememberTextMeasurer()
    val typography = MaterialTheme.typography
    val density = LocalDensity.current
    return remember(ribbons, rowWidth, typography, density) {
        val widest = ribbons.maxOfOrNull {
            val style = (if (it.label != null) typography.labelLarge else typography.labelSmall).copy(fontSize = RIBBON_MIN_FONT)
            measurer.measure(it.label ?: it.name, style, maxLines = 1).size.width.toFloat()
        } ?: 0f
        with(density) { ribbonColumns(rowWidth.toPx(), widest, RIBBON_GAP.toPx(), RIBBON_PADDING.toPx()) }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun RibbonTile(
    ribbon: BookmarksSheetState.Ribbon,
    currentLabel: String,
    marked: Boolean,
    editing: Boolean,
    canMark: Boolean,
    onOpen: () -> Unit,
    onAction: (String) -> Unit,
) {
    val used = ribbon.label != null
    // A free ribbon where nothing can be marked: shown, as there, but not a button.
    val inert = !used && (editing || !canMark)
    var menu by remember { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    val spoken = buildString {
        append(ribbon.name)
        append(if (used) ", ${ribbon.label}" else ", livre")
        if (ribbon.current) append(", este capítulo")
    }
    val tile = if (ribbon.current) colors.primaryContainer else colors.surfaceContainerHighest
    // From the larger label's line, used or free, so a row's tiles stay the same height.
    val minHeight = ribbonTileMinHeight(with(LocalDensity.current) { MaterialTheme.typography.labelLarge.lineHeight.toDp() })
    Box {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = tile,
            contentColor = if (ribbon.current) colors.onPrimaryContainer else colors.onSurface,
            // The chapter's own ribbon, told by more than its fill.
            border = if (ribbon.current) BorderStroke(2.dp, colors.primary) else null,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = minHeight)
                .alpha(if (inert) 0.38f else 1f)
                .combinedClickable(
                    enabled = !inert,
                    role = Role.Button,
                    onClick = {
                        when {
                            editing -> onAction("bookmark-remove")
                            used -> onOpen()
                            else -> onAction("bookmark-set")
                        }
                    },
                    onLongClick = if (used && !editing) ({ menu = true }) else null,
                    onClickLabel = when {
                        editing -> "Retirar o marcador"
                        used -> "Abrir a passagem"
                        else -> "Marcar $currentLabel"
                    },
                )
                // The spoken label only: merged, TalkBack added the name
                // under the ribbon ("Vermelho, livre. Vermelho").
                .clearAndSetSemantics { contentDescription = spoken },
        ) {
            Column(
                Modifier.padding(horizontal = RIBBON_PADDING, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Icon(
                    painterResource(if (used) R.drawable.ic_bookmark_filled else R.drawable.ic_bookmark),
                    contentDescription = null,
                    // The tone made for the tile it is on: the light theme's
                    // tones measured 1.3–2:1 on the dark brown of the chapter's
                    // own ribbon.
                    tint = ribbonTone(ribbon.color, dark = tile.luminance() < 0.5f) ?: colors.onSurface,
                    modifier = Modifier.size(32.dp),
                )
                Text(
                    // The passage it marks; free, its colour's name, as
                    // blue, indigo and violet are close.
                    ribbon.label ?: ribbon.name,
                    Modifier.padding(top = 6.dp),
                    style = if (used) MaterialTheme.typography.labelLarge else MaterialTheme.typography.labelSmall,
                    color = if (used) LocalContentColor.current else colors.onSurfaceVariant,
                    maxLines = 1,
                    autoSize = TextAutoSize.StepBased(minFontSize = RIBBON_MIN_FONT, maxFontSize = if (used) 14.sp else 11.sp),
                )
            }
        }
        if (editing && used) {
            Surface(
                shape = CircleShape,
                color = colors.error,
                contentColor = colors.onError,
                modifier = Modifier.offset((-6).dp, (-6).dp).size(24.dp),
            ) {
                Icon(painterResource(R.drawable.ic_remove), contentDescription = null, modifier = Modifier.padding(2.dp))
            }
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            IconMenuItem("Abrir", R.drawable.ic_menu_book) {
                menu = false
                onOpen()
            }
            // Not onto a chapter that has a ribbon (that one would come off),
            // nor onto a page that can't be marked.
            if (!marked && canMark) {
                IconMenuItem("Mover para $currentLabel", R.drawable.ic_bookmark) {
                    menu = false
                    onAction("bookmark-move")
                }
            }
            IconMenuItem("Remover marcador", R.drawable.ic_bookmark_remove, destructive = true) {
                menu = false
                onAction("bookmark-remove")
            }
        }
    }
}

@Composable
private fun IconMenuItem(label: String, @DrawableRes icon: Int, destructive: Boolean = false, onClick: () -> Unit) {
    val color = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    DropdownMenuItem(
        text = { Text(label, color = color) },
        leadingIcon = { Icon(painterResource(icon), contentDescription = null, tint = color) },
        onClick = onClick,
    )
}

// MARK: - As minhas notas

/** What «Restaurar» offers to pick: a copy is JSON, which some providers call text or plain bytes. */
private val RESTORE_TYPES = arrayOf("application/json", "text/plain", "application/octet-stream")

/**
 * The reader's notes and highlights, newest first, as a Material list; a row
 * opens its passage and closes the sheet, and a long press has what else can
 * be done with it. ⋮ holds «Guardar uma cópia» and
 * «Restaurar», which leave the sheet open: the web app refreshes it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun NotesSheet(chrome: ChromeController, sheet: Sheet.Notes) {
    val state = sheet.state
    val sheetState = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    val closer = rememberSheetCloser(chrome, sheet, sheetState)
    val colors = MaterialTheme.colorScheme
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var menu by remember { mutableStateOf(false) }
    // Here, not in the menu: the menu's content goes as it closes, and the picked file with it.
    val restore = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        // Null: cancelled, which says nothing.
        if (uri != null) {
            scope.launch {
                val text = withContext(Dispatchers.IO) {
                    try {
                        context.contentResolver.openInputStream(uri)?.let { SharedFiles.readText(it) }
                    } catch (_: Exception) {
                        // Gone since it was picked, or its permission with it.
                        null
                    }
                }
                chrome.restoreNotes(text)
            }
        }
    }

    ChromeSheet(chrome, sheet, sheetState) {
        Box {
            Column {
                // Not SheetTitleRow: ⋮ is small enough to stay on the line, and the title wraps.
                Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    SheetTitle(state.title, Modifier.weight(1f))
                    Box {
                        BarButton(R.drawable.ic_more_vert, "Mais opções") { menu = true }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(
                                text = { Text("Guardar uma cópia") },
                                enabled = state.canSave,
                                onClick = {
                                    menu = false
                                    chrome.send("notes-save-copy")
                                },
                            )
                            DropdownMenuItem(
                                text = { Text("Restaurar") },
                                onClick = {
                                    menu = false
                                    try {
                                        restore.launch(RESTORE_TYPES)
                                    } catch (_: ActivityNotFoundException) {
                                        // No file picker on this device: nothing to pick from.
                                    }
                                },
                            )
                        }
                    }
                    BarButton(R.drawable.ic_close, "Fechar") { closer.close() }
                }
                Column(Modifier.padding(horizontal = 24.dp)) {
                    Text(state.kept, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                    state.warning?.let { warning ->
                        Surface(
                            color = colors.errorContainer,
                            contentColor = colors.onErrorContainer,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                        ) {
                            Text(warning, Modifier.padding(horizontal = 16.dp, vertical = 12.dp), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
                if (state.entries.isEmpty()) {
                    Text(
                        state.empty,
                        Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp),
                        style = MaterialTheme.typography.bodyLarge,
                        color = colors.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                } else {
                    // Scrolls under the title, on a phone on its side too.
                    LazyColumn(Modifier.weight(1f, fill = false), contentPadding = PaddingValues(top = 8.dp, bottom = 16.dp)) {
                        items(state.entries, key = { it.key }) { entry ->
                            NoteRow(
                                entry,
                                onOpen = { closer.close { chrome.sendWithKey("notes-open", entry.key) } },
                                onEdit = { closer.close { chrome.sendWithKey("notes-edit", entry.key) } },
                                onAction = { chrome.sendWithKey(it, entry.key) },
                            )
                        }
                    }
                }
            }
            // Over the list: what «Restaurar» or «Guardar uma cópia» says, which the page's would be under the sheet.
            if (toastInSheet(sheet, chrome.toast)) ToastHost(chrome, Modifier.align(Alignment.BottomCenter), bottom = 16.dp)
        }
    }
}

/** Passage, colour and note (`spoken`), then what was written and the verses: each once. */
internal fun noteRowSpoken(entry: NotesSheetState.Entry) =
    listOfNotNull(entry.spoken, entry.title, entry.note, entry.text).filter { it.isNotEmpty() }.joinToString(". ")

/** An item of a row's long-press menu; [action] is what the web app hears. */
internal enum class NoteAction(val action: String, val label: String, @DrawableRes val icon: Int, val destructive: Boolean = false) {
    Edit("notes-edit", "Editar nota", R.drawable.ic_edit_note),
    Copy("notes-copy", "Copiar", R.drawable.ic_content_copy),
    Share("notes-share", "Partilhar", R.drawable.ic_share),
    Unmark("notes-unmark", "Tirar sublinhado", R.drawable.ic_ink_highlighter, destructive = true),
    Delete("notes-delete", "Apagar nota", R.drawable.ic_delete, destructive = true),
}

/** Only what the row has: a highlight has no note to edit or delete. */
internal fun noteActions(entry: NotesSheetState.Entry): List<NoteAction> = NoteAction.entries.filter {
    when (it) {
        NoteAction.Edit, NoteAction.Delete -> entry.note != null
        NoteAction.Unmark -> entry.color != null
        else -> true
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NoteRow(entry: NotesSheetState.Entry, onOpen: () -> Unit, onEdit: () -> Unit, onAction: (String) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        NoteRowContent(
            entry,
            Modifier.combinedClickable(
                role = Role.Button,
                onClickLabel = "Abrir a passagem",
                onLongClickLabel = "Mais opções",
                onLongClick = { menu = true },
                onClick = onOpen,
            ),
        )
        // In from the screen's edge, which the row touches.
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, offset = DpOffset(16.dp, 0.dp)) {
            val actions = noteActions(entry)
            for (item in actions) {
                if (item == actions.firstOrNull { it.destructive }) HorizontalDivider()
                IconMenuItem(item.label, item.icon, item.destructive) {
                    menu = false
                    if (item == NoteAction.Edit) onEdit() else onAction(item.action)
                }
            }
        }
    }
}

@Composable
private fun NoteRowContent(entry: NotesSheetState.Entry, modifier: Modifier) {
    val title = entry.title
    val note = entry.note
    val text = entry.text
    val colors = MaterialTheme.colorScheme
    val quiet = SpanStyle(color = colors.onSurfaceVariant, fontSize = MaterialTheme.typography.bodyMedium.fontSize)
    ListItem(
        leadingContent = {
            val color = entry.color
            if (color != null) {
                Box(Modifier.size(24.dp).background(Color(color.swatch), CircleShape))
            } else {
                Icon(painterResource(R.drawable.ic_edit_note), contentDescription = null)
            }
        },
        supportingContent = if (text == null && title == null && note == null) null else {
            {
                Column {
                    text?.let { Text(it, color = colors.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                    title?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    note?.let { Text(it, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                }
            }
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = modifier.clearAndSetSemantics { contentDescription = noteRowSpoken(entry) },
    ) {
        Text(
            buildAnnotatedString {
                append(entry.label)
                entry.color?.let { withStyle(quiet) { append(" · ${it.name}") } }
            },
        )
    }
}

// MARK: - Footnotes

/**
 * The notes as reading text: serif, justified and hyphenated like the
 * reader, at the reader's footnote size. References are links; tapping one
 * opens it and closes the sheet. The text can be selected and copied.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FootnotesSheet(chrome: ChromeController, sheet: Sheet.Footnotes) {
    val state = sheet.state
    val sheetState = rememberBottomSheetState(SheetValue.Hidden)
    val closer = rememberSheetCloser(chrome, sheet, sheetState)
    ChromeSheet(chrome, sheet, sheetState) {
        Column(Modifier.padding(start = 24.dp, end = 12.dp)) {
            SheetTitleRow(state.title, onClose = { closer.close() }, Modifier.padding(bottom = 12.dp))
            SheetWayBack(chrome, closer)
            Footnotes(state, Modifier.verticalScroll(rememberScrollState()).padding(end = 12.dp, bottom = 32.dp)) { link ->
                closer.close { chrome.footnoteLink(link) }
            }
        }
    }
}

/**
 * A verse's notes as reading text: serif or not, spaced, justified and hyphenated like the
 * reader, at the reader's footnote size, a paragraph each as in the edition.
 * References are links ([onLink] with their index); the text can be selected
 * and copied. The footnotes sheet's, and the note sheet's above its field.
 */
@Composable
private fun Footnotes(state: FootnotesSheetState, modifier: Modifier = Modifier, onLink: (Int) -> Unit) {
    val size = 17f * 1.06f * state.fontScale
    val style = TextStyle(
        fontFamily = if (state.serif) FontFamily.Serif else FontFamily.SansSerif,
        fontSize = size.sp,
        lineHeight = (1.4f * state.leading).em,
        letterSpacing = state.tracking.em,
        color = MaterialTheme.colorScheme.onSurface,
        textAlign = if (state.ragged) TextAlign.Start else TextAlign.Justify,
        // Portuguese hyphenation, whatever the phone's language; none when the
        // reader chose ragged-right, as the reader's.
        hyphens = if (state.hyphenate ?: true) Hyphens.Auto else Hyphens.None,
        localeList = LocaleList("pt-PT"),
        lineBreak = LineBreak.Paragraph,
    )
    SelectionContainer(modifier) {
        Column(verticalArrangement = Arrangement.spacedBy((size * 0.9f).dp)) {
            for (note in state.notes) {
                Text(noteText(note, size, state.tracking, onLink), style = style)
            }
        }
    }
}

/**
 * A verse's note: a field, ✕, and Apagar nota for a note that exists.
 * What is typed goes to the web app as it changes; the controller sends it
 * once more as the sheet goes. Alone, the field is focused with the keyboard
 * up. With the verse's footnotes (the one sheet for both symbols) what was
 * tapped comes first, the pencil's note or the footnotes, to be read: the
 * keyboard waits for a tap in the field.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun NoteSheet(chrome: ChromeController, sheet: Sheet.Note) {
    val state = sheet.state
    val footnotes = state.footnotes
    val sheetState = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    val closer = rememberSheetCloser(chrome, sheet, sheetState)
    val focus = remember { FocusRequester() }
    if (footnotes == null) LaunchedEffect(Unit) { focus.requestFocus() }
    var field by remember { mutableStateOf(noteField(sheet.text, toRead = state.noteFirst)) }
    // A phone on its side, keyboard up, has room for one line: the field, named
    // after the passage, and the buttons beside it, with no drag handle. Not
    // with footnotes, which need the sheet's height to be read.
    val landscape = LocalConfiguration.current.screenHeightDp < 480
    val short = landscape && footnotes == null
    // Typing under the footnotes: the field and its buttons come into view
    // above the keyboard, which pads the sheet as it rises.
    val writing = remember { BringIntoViewRequester() }
    var focused by remember { mutableStateOf(false) }
    val keyboard = WindowInsets.isImeVisible
    // Above the footnotes the note is shown whole, so far as leaves them in sight.
    val wholeLines = noteMaxLines(
        LocalConfiguration.current.screenHeightDp,
        with(LocalDensity.current) { MaterialTheme.typography.bodyLarge.lineHeight.toDp().value },
        keyboard,
    )
    LaunchedEffect(focused, keyboard) { if (focused && footnotes != null) writing.bringIntoView() }
    val noteInput: @Composable (Modifier) -> Unit = { modifier ->
        OutlinedTextField(
            value = field,
            onValueChange = {
                field = it
                // The cursor moving is a change here too.
                if (it.text != sheet.text) {
                    sheet.text = it.text
                    chrome.noteInput(it.text)
                }
            },
            modifier = modifier.focusRequester(focus).onFocusChanged {
                // Reached without a tap (TalkBack, a keyboard): on after the note, not
                // before it. A tap places the cursor itself, after this.
                if (it.isFocused && !focused && field.selection == TextRange.Zero) field = noteField(field.text)
                focused = it.isFocused
            },
            label = if (short) { { Text(state.title, maxLines = 1, overflow = TextOverflow.Ellipsis) } } else null,
            placeholder = { Text(state.placeholder) },
            minLines = if (landscape) 1 else 4,
            maxLines = when {
                short -> 2
                landscape -> 3
                state.noteFirst -> wholeLines
                else -> Int.MAX_VALUE
            },
            supportingText = if (short) null else { { Text(state.footnote) } },
        )
    }
    val delete: @Composable () -> Unit = {
        OutlinedButton(
            onClick = { closer.close { chrome.send("note-delete") } },
            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.error),
            contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
        ) {
            Icon(painterResource(R.drawable.ic_delete), contentDescription = null, Modifier.size(ButtonDefaults.IconSize))
            Spacer(Modifier.width(ButtonDefaults.IconSpacing))
            Text("Apagar nota")
        }
    }
    // ✕, as the other sheets close: what was typed is kept either way.
    val close: @Composable () -> Unit = { BarButton(R.drawable.ic_close, "Fechar") { closer.close() } }
    ChromeSheet(chrome, sheet, sheetState, handle = !landscape) {
        // While the keyboard is still on its way up it takes no Back, which
        // then closed the sheet along with it.
        val softKeyboard = LocalSoftwareKeyboardController.current
        BackHandler(enabled = focused && keyboard) { softKeyboard?.hide() }
        if (short) {
            Row(
                Modifier.imePadding().fillMaxWidth().padding(start = 24.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                noteInput(Modifier.weight(1f))
                if (state.canDelete) delete()
                close()
            }
        } else {
            Column(
                Modifier
                    .imePadding()
                    .verticalScroll(rememberScrollState())
                    .padding(start = 24.dp, end = 12.dp, top = if (landscape) 12.dp else 0.dp, bottom = 16.dp),
            ) {
                // On its side ✕ goes by the field, which stays above the keyboard.
                if (landscape) {
                    SheetTitle(state.title, Modifier.padding(top = 4.dp, bottom = 12.dp))
                } else {
                    SheetTitleRow(state.title, onClose = { closer.close() }, Modifier.padding(bottom = 8.dp))
                }
                // Not on a phone on its side, where the field has the room.
                if (!landscape) state.quote?.let {
                    Text(
                        it,
                        modifier = Modifier.padding(end = 12.dp, bottom = 12.dp),
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                // Opened from a footnote marker, as the footnotes sheet was: its way back with it.
                SheetWayBack(chrome, closer, noteSheetWayBack(state, chrome.toast))
                for (part in noteSheetParts(state)) {
                    // Named when the note comes first: the footnotes follow «Apagar nota».
                    if (state.noteFirst) {
                        Caption(if (part == NotePart.Note) "Notas pessoais" else "Notas de rodapé")
                        Spacer(Modifier.height(8.dp))
                    }
                    when (part) {
                        NotePart.Footnotes -> footnotes?.let {
                            Footnotes(it, Modifier.padding(end = 12.dp, bottom = 16.dp)) { link ->
                                closer.close { chrome.footnoteLink(link) }
                            }
                        }
                        NotePart.Note -> if (landscape) {
                            // On its side, the buttons beside the field, as without
                            // footnotes: above the keyboard there is room for that row only.
                            Row(
                                Modifier.bringIntoViewRequester(writing),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                noteInput(Modifier.weight(1f))
                                // Level with the field's first line, not with the line under it.
                                Row(
                                    Modifier.heightIn(min = OutlinedTextFieldDefaults.MinHeight),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (state.canDelete) delete()
                                    close()
                                }
                            }
                        } else {
                            Column(Modifier.bringIntoViewRequester(writing)) {
                                noteInput(Modifier.fillMaxWidth().padding(end = 12.dp))
                                if (state.canDelete) Box(Modifier.padding(top = 8.dp)) { delete() }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** The note sheet's parts, in the order they're read. */
internal enum class NotePart { Footnotes, Note }

internal fun noteSheetParts(state: NoteSheetState): List<NotePart> =
    when {
        state.footnotes == null -> listOf(NotePart.Note)
        state.noteFirst -> listOf(NotePart.Note, NotePart.Footnotes)
        else -> listOf(NotePart.Footnotes, NotePart.Note)
    }

/**
 * The field's lines above the footnotes: under a third of the screen, however
 * large the text; four while typing, to leave «Apagar nota» over the keyboard.
 */
internal fun noteMaxLines(screenHeightDp: Int, lineDp: Float, keyboard: Boolean = false): Int =
    if (keyboard) 4 else (screenHeightDp * 0.3f / lineDp).toInt().coerceAtLeast(4)

/**
 * A note with the cursor after it, to write on, as iOS opens it. One opened to
 * be read has it at the start: the field scrolls to the cursor, and a tap
 * places it anyway.
 */
internal fun noteField(text: String, toRead: Boolean = false) = TextFieldValue(text, TextRange(if (toRead) 0 else text.length))

/**
 * The notes sheet shows what its own actions say («Restaurar», Desfazer), as
 * the page's would be under it. A way back from before stays the page's: it
 * would float over the list for good.
 */
internal fun toastInSheet(sheet: Sheet?, toast: Toast?): Boolean =
    sheet is Sheet.Notes && toast != null && (toast.fromNotes || !toast.button)

/** The toast a sheet offers in its place: one that's a button. */
internal fun sheetWayBack(toast: Toast?): Toast? = toast?.takeIf { it.button }

/** The note sheet offers it with the verse's footnotes, as the footnotes sheet did; the plain editor doesn't. */
internal fun noteSheetWayBack(state: NoteSheetState, toast: Toast?): Toast? = if (state.footnotes != null) sheetWayBack(toast) else null

/**
 * The snackbar's way back, which is under the sheet: offered under its
 * title, where the sheet's height can't hide it. A tap closes the sheet and
 * goes back.
 */
@Composable
private fun SheetWayBack(chrome: ChromeController, closer: SheetCloser, toast: Toast? = sheetWayBack(chrome.toast)) {
    toast?.let { back ->
        TextButton(
            onClick = { closer.close { chrome.toastDone(back, tapped = true) } },
            modifier = Modifier.heightIn(min = 48.dp).offset(x = (-12).dp),
        ) {
            Icon(painterResource(R.drawable.ic_undo), contentDescription = null)
            Text(back.message, Modifier.padding(start = 8.dp), maxLines = 2)
        }
    }
}

/**
 * A note: its marker in bold, a little larger, then its text, references as
 * links. One en space after the marker, which justification doesn't stretch
 * as it would two spaces.
 */
internal fun noteText(note: FootnotesSheetState.Note, size: Float, tracking: Float, onLink: (Int) -> Unit) = buildAnnotatedString {
    // The marker carries its own full stop ("3.").
    withStyle(SpanStyle(fontWeight = FontWeight.Bold, fontSize = (size * 1.04f).sp)) { append(note.reference) }
    append("\u2002")
    for (part in note.parts) {
        val link = part.link
        if (link == null) {
            append(part.text)
        } else {
            withLink(
                LinkAnnotation.Clickable(
                    tag = "nota-$link",
                    styles = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline)),
                ) { onLink(link) },
            ) { append(part.text) }
        }
    }
    // Between words, 3.5 times what is between letters, as the reader's text
    // (styles.css): Compose spaces letters only, so the spaces take it.
    if (tracking > 0) {
        for ((index, char) in toAnnotatedString().text.withIndex()) {
            if (char == ' ' || char == '\u00A0') addStyle(SpanStyle(letterSpacing = (tracking * 4.5f).em), index, index + 1)
        }
    }
}
