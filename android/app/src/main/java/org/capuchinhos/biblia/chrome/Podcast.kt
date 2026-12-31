package org.capuchinhos.biblia.chrome

import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.runtime.collectAsState
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.ui.layout.layout
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.AnchoredDraggableState
import androidx.compose.foundation.gestures.DraggableAnchors
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.anchoredDraggable
import androidx.compose.foundation.gestures.animateTo
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.zIndex
import kotlin.math.roundToInt
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.BottomSheetScaffold
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberBottomSheetScaffoldState
import androidx.compose.material3.rememberStandardBottomSheetState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.material3.DropdownMenu
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.ui.unit.Dp
import android.provider.Settings
import androidx.compose.material3.SliderColors
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.SliderState
import androidx.compose.runtime.SideEffect
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.ui.unit.DpSize
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import android.os.Build
import androidx.compose.ui.platform.LocalContext
import android.view.HapticFeedbackConstants
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.Image
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.runtime.produceState
import kotlin.coroutines.resume
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.NumberFormat
import java.util.Locale
import kotlinx.coroutines.delay
import org.capuchinhos.biblia.R

/**
 * ▶ and ⏸ say what they play: «Ouvir o +365» in a day of the plan, «Ouvir
 * Mateus 5» for a chapter's own (blind playtest).
 */
internal fun podcastToggleLabel(podcast: PodcastState): String {
    val what = if (podcast.context == null && podcast.caption.isNotEmpty()) podcast.caption else "o +365"
    return "${if (podcast.playing) "Pausar" else "Ouvir"} $what"
}

/**
 * "1×", "1⅒×", "1¼×", "1½×", "¾×": fractions, which read at a glance on a
 * small button; anything else with the decimal comma, whatever the device's
 * language. Rounded first: 1.1 − 1 is not quite 0.1 in floating point.
 */
internal fun podcastSpeedTitle(rate: Double): String =
    // "1,2×", with the decimal comma, as the web's (the slider has every 0,05).
    NumberFormat.getNumberInstance(Locale.forLanguageTag("pt-PT")).apply { maximumFractionDigits = 2 }.format(rate) + "×"

/**
 * The +365 player's card, the sheet's open height: the passage (still opening
 * the picker) with what plays or where under it, the scrubber, then
 * ⏮ ↺15 ▶ ↻15 ⏭, where ⏮ ⏭ step through the episode's
 * readings, not the book's chapters. The web sends where the episode is at
 * most once a second, in whole seconds: between, the scrubber runs on by the
 * rate, so it glides rather than ticks.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun PodcastCard(
    chrome: ChromeController,
    podcast: PodcastState,
    passage: String,
    passageAccessibility: String,
    opensPicker: Boolean,
    device: String?,
    enabled: Boolean,
    /** False while tucked behind the mini: composed for its height, unseen. */
    open: Boolean,
    modifier: Modifier = Modifier,
    /** The side panel: always the stacked rows, however short the screen (it is beside the text, not over it). */
    stacked: Boolean = false,
) {
    val length = podcast.length
    val seekable = enabled && podcast.loaded && length > 0
    // Where the scrubber was last told it is, and when; re-anchored by each
    // state, and by a seek, so a release doesn't snap back to the old place
    // before the web's next state.
    var base by remember { mutableDoubleStateOf(podcast.elapsed) }
    var since by remember { mutableLongStateOf(System.nanoTime()) }
    var now by remember { mutableLongStateOf(since) }
    var dragging by remember { mutableStateOf<Float?>(null) }
    // Set by a drag's first move, not by TalkBack's or a key's step: only a drag snaps to a verse.
    var touching by remember { mutableStateOf(false) }
    LaunchedEffect(podcast.elapsed, podcast.running, podcast.rate) {
        if (dragging == null) {
            base = podcast.elapsed
            since = System.nanoTime()
            now = since
        }
    }
    // Not while the app or the card is out of sight (battery): nothing to draw then.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val shown by lifecycle.currentStateFlow.collectAsState()
    val ticks = podcastCardMoves(open, shown) && podcast.running
    LaunchedEffect(ticks) {
        while (ticks) {
            now = System.nanoTime()
            delay(250)
        }
    }
    val position = dragging?.toDouble()
        ?: podcastPosition(base, (now - since).coerceAtLeast(0) / 1e9, podcast.rate, length, podcast.running)

    val short = !stacked && LocalConfiguration.current.screenHeightDp < 480
    Column(modifier.padding(start = 8.dp, end = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        // The reader's bar names the chapter and opens the picker: there the card says only what
        // the bar doesn't (a plan day's «+365 · Dia 2»); on the +365 page, what plays (owner).
        val heading = podcastCardHeading(podcast, device, opensPicker)
        // ✕ on the card's left, as iOS: beside the heading, or else beside the transport.
        val close: (@Composable () -> Unit)? =
            if (cardShowsClose(chrome.state, podcast, LocalConfiguration.current.screenWidthDp)) {
                { CardClose(chrome, podcast, enabled) }
            } else {
                null
            }
        val transportClose = close.takeIf { heading == null }
        if (heading != null) {
            Header(heading.first, heading.second, passageAccessibility.takeIf { heading.first != null }, podcastCardMoves(open, shown), close)
            // One rhythm between the rows as seen, ROW_GAP (owner: cramped, then uneven).
            Spacer(Modifier.height(ROW_GAP - 8.dp))
        }
        // Held while the next chapter loads, its ticks not known yet: the card mustn't shrink and grow back (owner).
        val ticksHeld = remember { booleanArrayOf(false) }
        // The side card keeps the row from the start for a chapter (a day has no ticks): it must not grow when they arrive.
        ticksHeld[0] = podcastTicksShow(ticksHeld[0], podcast) || (stacked && !podcast.inPlan)
        val keptTicks = ticksHeld[0]
        val scrubber = @Composable { rowModifier: Modifier ->
            // The ticks' numbers float above the slider: a row's worth of room for them, once.
            val ticksRoom = if (keptTicks) TICKS_ROOM else 0.dp
            Row(rowModifier.padding(start = 8.dp, end = 8.dp, top = ticksRoom), verticalAlignment = Alignment.CenterVertically) {
                val style = MaterialTheme.typography.labelSmall
                val color = MaterialTheme.colorScheme.onSurfaceVariant
                // The slider says both to TalkBack: "1:03 de 3:44".
                Text(podcastClock(position), style = style, color = color, modifier = Modifier.clearAndSetSemantics {})
                // The card's own colours, not Expressive's pale secondary track and tall bar (owner, Pixel 8a).
                val colors = podcastSliderColors()
                val interaction = remember { MutableInteractionSource() }
                val range = 0f..(if (length > 0) length.toFloat() else 1f)
                val slider = remember(range) { SliderState(0f, 0, range) }
                val shown = if (length > 0) position.toFloat() else 0f
                SideEffect { if (dragging == null) slider.value = shown }
                // A drag's start is the only thing that says a finger, not TalkBack or a tap on the track, moves it.
                LaunchedEffect(interaction) {
                    interaction.interactions.collect { if (it is DragInteraction.Start) touching = true }
                }
                // The label floats over the slider (offset draws, it takes no room), the row stays as it is.
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    if (ticksRoom > 0.dp) SectionTicks(podcast.ticks, length, Modifier.padding(horizontal = 12.dp))
                    Slider(
                        state = slider,
                        onValueChange = { dragging = it; slider.value = it },
                        colors = colors,
                        interactionSource = interaction,
                        thumb = {
                            SliderDefaults.Thumb(interaction, colors = colors, enabled = seekable, thumbSize = DpSize(THUMB_WIDTH, 24.dp))
                        },
                        onValueChangeFinished = {
                            dragging?.let { released ->
                                val seconds = if (touching) {
                                    verseAt(podcast.verses, released.toDouble())?.at ?: released.toDouble()
                                } else {
                                    released.toDouble()
                                }
                                base = seconds
                                since = System.nanoTime()
                                now = since
                                chrome.podcastSeek(seconds)
                            }
                            dragging = null
                            touching = false
                        },
                        enabled = seekable,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp)
                            .semantics {
                                contentDescription = "Posição na leitura"
                                stateDescription = "${podcastClock(position)} de ${podcastClock(length)}"
                            },
                    )
                    val under = if (touching && dragging != null) verseAt(podcast.verses, position) else null
                    if (under != null) {
                        Text(
                            "Versículo ${under.verse}",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.inverseOnSurface,
                            modifier = Modifier
                                // No height of its own: offset only moved where it drew, and the pill, taller than
                                // the slider, grew the card while the drag lasted (owner, TCL).
                                .layout { measurable, constraints ->
                                    val pill = measurable.measure(constraints.copy(minHeight = 0))
                                    layout(pill.width, 0) { pill.place(0, -pill.height / 2 - 36.dp.roundToPx()) }
                                }
                                .background(MaterialTheme.colorScheme.inverseSurface, RoundedCornerShape(8.dp))
                                .padding(horizontal = 10.dp, vertical = 4.dp)
                                .clearAndSetSemantics {},
                        )
                    }
                }
                Text(
                    "−" + podcastClock(if (length > 0) length - position else 0.0),
                    style = style,
                    color = color,
                    modifier = Modifier.clearAndSetSemantics {},
                )
            }
        }
        // The slider at its own height (the card's mustn't change); the buttons keep their touch targets (Transport).
        val slim = @Composable { rowModifier: Modifier ->
            CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides 0.dp) { scrubber(rowModifier) }
        }
        if (short) {
            // A phone on its side: the buttons and the scrubber in one row,
            // a third of the card's height back to the text (blind playtest:
            // it covered ~60% of it).
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                transportClose?.invoke()
                Transport(chrome, podcast, enabled)
                slim(Modifier.weight(1f))
            }
        } else {
            slim(Modifier)
            Spacer(Modifier.height(ROW_GAP))
            // Play stays in the middle: the ✕ stands at the start, outside the row's buttons.
            Box(Modifier.fillMaxWidth()) {
                Transport(chrome, podcast, enabled, Modifier.align(Alignment.Center), beside = if (transportClose != null) 2 * 48f else 0f)
                transportClose?.let { Box(Modifier.align(Alignment.CenterStart)) { it() } }
            }
        }
        Spacer(Modifier.height(ROW_GAP - 8.dp))
        Utilities(chrome, podcast, device, enabled)
    }
}

/** How often a long title scrolls by: for ever, an open card redrew the screen 60 times a second, even paused (battery). */
private const val TITLE_PASSES = 3

/** Whether the card's clock and title may move: only where they are seen. */
internal fun podcastCardMoves(open: Boolean, app: Lifecycle.State): Boolean = open && app.isAtLeast(Lifecycle.State.STARTED)

/**
 * What plays ([title]) with its [line] tight under it, centred, one block for TalkBack. No ⌄:
 * the sheet's drag handle tucks the card (owner); the 🌙 is among the chips.
 */
@Composable
private fun Header(title: String?, line: String?, spoken: String?, moves: Boolean, close: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
    // The ✕ at the start, as much room at the end, so the heading stays centred.
    close?.invoke()
    Column(
        Modifier
            .weight(1f)
            .padding(horizontal = if (close != null) 8.dp else 16.dp)
            .clearAndSetSemantics { contentDescription = listOfNotNull(spoken ?: title, line).joinToString(", ") },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        title?.let { text ->
            // A long title scrolls after 2 s at rest, [TITLE_PASSES] times, then rests at its start; with animations off it truncates. Not behind the mini:
            // it redrew the whole screen 60 times a second there, unseen, playing or paused (battery).
            val context = LocalContext.current
            val moving = remember {
                Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
            }
            // Keyed: the next part's title scrolls anew.
            key(text) {
                Text(
                    text,
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = if (moving) TextOverflow.Clip else TextOverflow.Ellipsis,
                    modifier = if (moving && moves) Modifier.basicMarquee(iterations = TITLE_PASSES, initialDelayMillis = 2000) else Modifier,
                )
            }
        }
        line?.let {
            Text(
                it,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
    if (close != null) Spacer(Modifier.width(48.dp))
    }
}

/** The ✕ that ends a plan day («Terminar») or closes the player, as the mini's and the strip's. */
internal fun podcastCloseLabel(podcast: PodcastState): String = if (podcast.inPlan) "Terminar" else "Fechar o leitor"

/**
 * The open card's ✕ (owner, Dec 9): where no 🎧 on the bar closes the player (it went into ⋮ on a narrow
 * phone, or the page has none) or the ✕ means more than closing (a plan day's «Terminar»).
 */
internal fun cardShowsClose(state: ChromeState, podcast: PodcastState, widthDp: Int): Boolean =
    podcast.canClose && (podcast.inPlan || state.mode != ChromeMode.Reader || BarAction.Listen !in barActionsShown(state, widthDp))

@Composable
private fun CardClose(chrome: ChromeController, podcast: PodcastState, enabled: Boolean) {
    val view = LocalView.current
    IconButton(onClick = { view.tap(); chrome.send("podcast-close") }, enabled = enabled) {
        Icon(painterResource(R.drawable.ic_close), contentDescription = podcastCloseLabel(podcast))
    }
}

private val TICKS_ROOM = 22.dp
private val THUMB_WIDTH = 4.dp

/**
 * Section ticks with their verse numbers over the slider's track, under its
 * thumb (drawn first). The thumb's centre travels the width less its own
 * (the Thumb above is 4 dp wide), so a tick at t sits where the thumb would.
 * Decoration: TalkBack already has the slider.
 */
@Composable
private fun SectionTicks(ticks: List<VerseMark>, length: Double, modifier: Modifier) {
    val measurer = rememberTextMeasurer()
    val style = MaterialTheme.typography.labelSmall.copy(
        fontSize = 10.sp,
        fontFeatureSettings = "tnum",
        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
    )
    val tickColor = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f)
    Spacer(
        modifier
            .fillMaxWidth()
            .height(1.dp)
            .clearAndSetSemantics {}
            .drawBehind {
                val inset = THUMB_WIDTH.toPx() / 2
                val labels = ticks.associate { it.verse to measurer.measure(it.verse.toString(), style) }
                val spots = tickSpots(ticks, length, size.width - 2 * inset, 4.dp.toPx()) { labels.getValue(it).size.width.toFloat() }
                for (spot in spots) {
                    val x = inset + spot.x
                    // The track is this spacer's line: ticks sit just above the thumb's half height, numbers over them.
                    drawLine(tickColor, Offset(x, -13.dp.toPx()), Offset(x, -7.dp.toPx()), strokeWidth = 1.dp.toPx())
                    if (spot.labelled) {
                        val label = labels.getValue(spot.verse)
                        drawText(label, topLeft = Offset(x - label.size.width / 2f, -13.dp.toPx() - label.size.height))
                    }
                }
            },
    )
}

/** The scrubber in the card's colours: primary, its track's rest a tint of it. */
@Composable
private fun podcastSliderColors(): SliderColors {
    val primary = MaterialTheme.colorScheme.primary
    return SliderDefaults.colors(
        thumbColor = primary,
        activeTrackColor = primary,
        inactiveTrackColor = primary.copy(alpha = 0.24f),
        activeTickColor = MaterialTheme.colorScheme.onPrimary,
        inactiveTickColor = primary,
    )
}

/** ⏮ or ⏭, the card's and the mini's: through the episode's readings; disabled where there is none. */
@Composable
private fun SkipButton(chrome: ChromeController, podcast: PodcastState, enabled: Boolean, next: Boolean) {
    val label = if (next) podcast.nextLabel else podcast.previousLabel
    val view = LocalView.current
    BarButton(
        if (next) R.drawable.ic_skip_next_filled else R.drawable.ic_skip_previous_filled,
        label ?: if (next) "Seguinte" else "Anterior",
        enabled && label != null,
    ) { view.tap(); chrome.send(if (next) "podcast-next" else "podcast-previous") }
}

/** TalkBack hears that ▶/⏸ is waiting for the stream. */
private fun Modifier.loadingState(loading: Boolean) = if (loading) semantics { stateDescription = "A carregar" } else this

/**
 * Material's ring just outside ▶/⏸ while the stream loads. [boxed] is
 * `matchParentSize()`: the ring takes no part in the box's measuring and
 * overflows it centred, so neither the row nor the sheet's height changes as
 * it comes and goes (owner, Pixel 8a: they did). A still arc with the
 * system's animations off.
 */
@Composable
private fun LoadingRing(diameter: Dp, stroke: Dp, color: Color, boxed: Modifier) {
    val context = LocalContext.current
    val moving = remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
    }
    val modifier = boxed.requiredSize(diameter).clearAndSetSemantics {}
    if (moving) {
        CircularProgressIndicator(modifier, color = color, strokeWidth = stroke)
    } else {
        CircularProgressIndicator(progress = { 0.75f }, modifier, color = color, strokeWidth = stroke, trackColor = Color.Transparent)
    }
}

/**
 * What the 🌙 says beside it: «12 min», «Fim» for an end. Short: «Parar em 15 min» squeezed the
 * title (iPhone); the spoken name and the menu say what it does.
 */
internal fun sleepShortLabel(sleep: String): String = if (sleep.startsWith("Fim")) "Fim" else sleep

/** The 🌙's spoken name: «Temporizador: parar no fim do capítulo». */
internal fun sleepDescription(sleep: String?): String =
    if (sleep == null) "Temporizador" else "Temporizador: " + if (sleep.startsWith("Fim")) "parar no ${sleep.lowercase()}" else "parar em $sleep"

/** The menu's first line while one is set: how long, or which end. */
internal fun sleepLeftLine(sleep: String): String = if (sleep.startsWith("Fim")) "Até ao ${sleep.lowercase()}" else "Restam $sleep"

/** The sleep menu's choices: what each says and the minutes it sends (-1 = end of the chapter, -2 = of the day). */
internal val SLEEP_CHOICES = listOf(
    "15 minutos" to 15,
    "30 minutos" to 30,
    "45 minutos" to 45,
    "60 minutos" to 60,
    "Fim do capítulo" to -1,
    "Fim do dia" to -2,
)

/** 🌙: outline while off, filled while a timer runs; a menu of how long, and «Desligar». */
@Composable
private fun SleepButton(chrome: ChromeController, podcast: PodcastState, enabled: Boolean) {
    val sleep = podcast.sleep
    var open by remember { mutableStateOf(false) }
    val view = LocalView.current
    Box {
        val description = sleepDescription(sleep)
        val icon = if (sleep == null) R.drawable.ic_dark_mode else R.drawable.ic_bedtime_filled
        // A chip as its neighbours: the moon alone, or «🌙 12 min» selected while it runs.
        FilterChip(
            selected = sleep != null,
            onClick = { open = true },
            enabled = enabled,
            label = {
                if (sleep == null) {
                    Icon(painterResource(icon), null, Modifier.size(FilterChipDefaults.IconSize))
                } else {
                    Text(sleepShortLabel(sleep), maxLines = 1, softWrap = false)
                }
            },
            leadingIcon = sleep?.let { { Icon(painterResource(icon), null, Modifier.size(FilterChipDefaults.IconSize)) } },
            modifier = Modifier.clearAndSetSemantics {
                contentDescription = description
                role = Role.Button
                onClick { open = true; true }
            },
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            if (sleep != null) {
                DropdownMenuItem(text = { Text(sleepLeftLine(sleep)) }, onClick = {}, enabled = false)
            }
            sleepChoices(SLEEP_CHOICES, podcast).forEach { (label, minutes) ->
                DropdownMenuItem(text = { Text(label) }, onClick = { view.tap(); open = false; chrome.podcastSleep(minutes) })
            }
            if (sleep != null) {
                DropdownMenuItem(text = { Text("Desligar") }, onClick = { view.tap(); open = false; chrome.podcastSleep(0) })
            }
        }
    }
}

/** Auto, Sincronizar and the speed as M3 chips, centred; each is hidden where the web offers none. */
@Composable
private fun Utilities(chrome: ChromeController, podcast: PodcastState, device: String?, enabled: Boolean) {
    val view = LocalView.current
    // Wraps to a second line rather than run off a narrow phone (five chips with «Sincronizar»).
    FlowRow(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        podcast.continuous?.let { on ->
            FilterChip(
                selected = on,
                onClick = { haptic(view, !on); chrome.send("podcast-continuous") },
                enabled = enabled,
                // «Auto ⏭»: on/off is the chip's selected state, not its words.
                label = { Text("Auto", maxLines = 1) },
                trailingIcon = { Icon(painterResource(R.drawable.ic_skip_next_filled), null, Modifier.size(FilterChipDefaults.IconSize)) },
                modifier = Modifier.semantics { contentDescription = "Reprodução contínua" },
            )
        }
        podcast.sticky?.let { on ->
            FilterChip(
                selected = on,
                onClick = { view.tap(); chrome.send("podcast-sticky") },
                enabled = enabled,
                label = { Text("Sincronizar", maxLines = 1) },
                leadingIcon = { Icon(painterResource(R.drawable.ic_menu_book), null, Modifier.size(FilterChipDefaults.IconSize)) },
                modifier = Modifier.semantics { contentDescription = "O áudio segue a leitura" },
            )
        }
        Speed(chrome, podcast, enabled)
        // The glyph alone: TalkBack hears the device; on the +365 page the line under the title names it too.
        device?.let { name ->
            val context = LocalContext.current
            AssistChip(
                onClick = { view.tap(); showOutputSwitcher(context) },
                enabled = enabled,
                label = { Icon(painterResource(R.drawable.ic_speaker), null, Modifier.size(AssistChipDefaults.IconSize)) },
                modifier = Modifier.semantics {
                    contentDescription = "Reproduzir em"
                    stateDescription = name
                },
            )
        }
        // The sleep timer among the player's other settings (Material), not alone in a title row.
        SleepButton(chrome, podcast, enabled)
    }
}

/** A light tap on a button's click, as the keys of the system keyboard (honours the system's touch feedback setting). */
private fun android.view.View.tap() = performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)

/** A toggle's haptic, as the system's own toggles. */
private fun haptic(view: android.view.View, on: Boolean) {
    view.performHapticFeedback(
        if (Build.VERSION.SDK_INT >= 34) {
            if (on) HapticFeedbackConstants.TOGGLE_ON else HapticFeedbackConstants.TOGGLE_OFF
        } else {
            HapticFeedbackConstants.CONTEXT_CLICK
        },
    )
}


/** The transport row's width with Material's 48 dp touch targets: ⏮ −15 +15 ⏭ and ▶'s 56 dp. */
private const val TRANSPORT_DP = 4 * 48 + 56

/** Whether [roomDp] holds the transport at 48 dp a button; else (a 640 dp phone's side card) they close up to their 40 dp. */
internal fun transportTouchTargets(roomDp: Float): Boolean = roomDp >= TRANSPORT_DP

/**
 * ⏮ ↺15 ▶/⏸ ↻15 ⏭: ⏮ and ⏭ always both show, so play stays in the middle;
 * one with nowhere to go is disabled, not gone. Drawn 40 dp, touched 48 dp (Material) where the card has the room.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun Transport(
    chrome: ChromeController,
    podcast: PodcastState,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    /** What else the row keeps room for (dp): the ✕ at its start, mirrored at its end. */
    beside: Float = 0f,
) {
    val view = LocalView.current
    // The card's inner width: the side card's (less its handle and padding), else the screen's less the padding.
    val room = if (chrome.podcastSide > 0) chrome.podcastSide - 40f else LocalConfiguration.current.screenWidthDp - 16f
    val target = if (transportTouchTargets(room - beside)) 48.dp else 0.dp
    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides target) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        SkipButton(chrome, podcast, enabled, next = false)
        val look = podcastSkipLook(podcast)
        BarButton(
            if (look.badge != null) R.drawable.ic_replay_arrow else R.drawable.ic_replay_15,
            look.backLabel, enabled && podcast.loaded, badge = look.badge,
        ) { view.tap(); if (podcast.skipsByVerse) chrome.podcastVerse(-1) else chrome.podcastSkip(-15) }
        val canPress = enabled && (podcast.playing || podcast.canPlay)
        Box(contentAlignment = Alignment.Center) {
            FilledIconButton(
                onClick = { view.tap(); chrome.send("podcast-toggle") },
                enabled = canPress,
                shapes = IconButtonDefaults.shapes(),
                modifier = Modifier.size(56.dp).loadingState(podcast.loading),
            ) {
                Icon(
                    painterResource(if (podcast.playing) R.drawable.ic_pause_filled else R.drawable.ic_play_arrow_filled),
                    contentDescription = podcastToggleLabel(podcast),
                )
            }
            if (podcast.loading) LoadingRing(66.dp, 3.dp, MaterialTheme.colorScheme.primary, Modifier.matchParentSize())
        }
        BarButton(
            if (look.badge != null) R.drawable.ic_forward_arrow else R.drawable.ic_forward_15,
            look.forwardLabel, enabled && podcast.loaded, badge = look.badge,
        ) { view.tap(); if (podcast.skipsByVerse) chrome.podcastVerse(1) else chrome.podcastSkip(15) }
        SkipButton(chrome, podcast, enabled, next = true)
    }
    }
}

/**
 * "1,2×": a tap opens a slider from ½× to 2× a tenth at a time, with
 * «Normal (1×)» (owner: cycling the speeds was hard to land on).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Speed(chrome: ChromeController, podcast: PodcastState, enabled: Boolean) {
    var open by remember { mutableStateOf(false) }
    val view = LocalView.current
    AssistChip(
        onClick = { view.tap(); open = true },
        enabled = enabled,
        label = { Text(podcastSpeedTitle(podcast.rate), maxLines = 1, softWrap = false, modifier = Modifier.clearAndSetSemantics {}) },
        modifier = Modifier.semantics {
            contentDescription = "Velocidade"
            stateDescription = podcast.rateAccessibilityLabel
        },
    )
    // A bottom sheet, as Material has a player's supplementary choices (owner: not a card over the card).
    if (open) SpeedSheet(chrome, podcast.rate, podcast.skipBy) { open = false }
}

/** The speed's bottom sheet: the player's, and the +365 page's (its web player). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SpeedSheet(chrome: ChromeController, rate: Double, skipBy: String? = null, onDismiss: () -> Unit) {
    run {
        ModalBottomSheet(
            onDismissRequest = onDismiss,
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
        ) {
            // What the slider shows while dragged, before the web's next state.
            var chosen by remember(rate) { mutableFloatStateOf(rate.toFloat()) }
            Column(
                Modifier.fillMaxWidth().widthIn(max = 640.dp).align(Alignment.CenterHorizontally)
                    .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Velocidade", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                    Text(podcastSpeedTitle(chosen.toDouble()), style = MaterialTheme.typography.titleLarge)
                }
                // The usual speeds a tap each (owner: B); the slider for the rest. Material's
                // own single choice: one line each, no check squeezing the number.
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 8.dp)) {
                    SPEED_PRESETS.forEachIndexed { index, preset ->
                        SegmentedButton(
                            selected = kotlin.math.abs(chosen - preset) < 0.001f,
                            onClick = { chosen = preset; chrome.podcastRate(preset.toDouble()) },
                            shape = SegmentedButtonDefaults.itemShape(index, SPEED_PRESETS.size),
                            icon = {},
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.semantics { contentDescription = podcastSpeedTitle(preset.toDouble()) },
                        ) {
                            Text(podcastSpeedTitle(preset.toDouble()), maxLines = 1, softWrap = false)
                        }
                    }
                }
                Slider(
                    value = chosen,
                    onValueChange = { chosen = snapSpeed(it) },
                    onValueChangeFinished = { chrome.podcastRate(chosen.toDouble()) },
                    valueRange = MIN_SPEED..MAX_SPEED,
                    // Snapped to 0,05 steps as it moves; no stop dots along the track (owner: cluttered).
                    modifier = Modifier.semantics {
                        contentDescription = "Velocidade"
                        stateDescription = podcastSpeedTitle(chosen.toDouble())
                    },
                )
                Row(Modifier.fillMaxWidth()) {
                    Text(podcastSpeedTitle(MIN_SPEED.toDouble()), style = MaterialTheme.typography.labelSmall, modifier = Modifier.weight(1f))
                    Text(podcastSpeedTitle(MAX_SPEED.toDouble()), style = MaterialTheme.typography.labelSmall)
                }
                // The web keeps the choice and sends it back: what is shown is what it says. Not on the +365 page's sheet, which has no verses to skip by.
                if (skipBy != null) {
                    var picked by remember(skipBy) { mutableStateOf(skipBy) }
                    Text("Saltar", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 16.dp))
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                        SKIP_CHOICES.forEachIndexed { index, (value, label) ->
                            SegmentedButton(
                                selected = picked == value,
                                onClick = { picked = value; chrome.podcastSkipBy(value) },
                                shape = SegmentedButtonDefaults.itemShape(index, SKIP_CHOICES.size),
                                icon = {},
                            ) {
                                Text(label, maxLines = 1, softWrap = false)
                            }
                        }
                    }
                }
            }
        }
    }
}

internal const val MIN_SPEED = 0.5f
internal const val MAX_SPEED = 2f
internal const val SPEED_STEPS = 29

/** «Saltar»'s two choices: what the web stores, and what the sheet says. */
internal val SKIP_CHOICES = listOf("time" to "15 s", "verse" to "Versículo")

/** The speeds offered a tap each, as the web's (SPEED_PRESETS). */
internal val SPEED_PRESETS = listOf(0.8f, 1f, 1.2f, 1.5f, 2f)

/** [speed] on the slider's 0,05 steps (owner), within its ends. */
internal fun snapSpeed(speed: Float): Float =
    (kotlin.math.round(speed * 20) / 20).coerceIn(MIN_SPEED, MAX_SPEED)

/** The sheet's height for the page's `collapsed`: the mini, or the card. */
@OptIn(ExperimentalMaterial3Api::class)
internal fun podcastSheetValue(collapsed: Boolean): SheetValue =
    if (collapsed) SheetValue.PartiallyExpanded else SheetValue.Expanded

/** How open the sheet is from [visible] px of it: 0 at the [mini] height, 1 at the [card]'s. */
internal fun podcastSheetOpen(visible: Float, mini: Float, card: Float): Float =
    ((visible - mini) / (card - mini).coerceAtLeast(1f)).coerceIn(0f, 1f)

/**
 * Material's drag handle is a 4 dp bar with 22 dp above and below (a 48 dp touch region). The sheet's row is
 * laid out [HANDLE_TRIM] shorter, so the content starts 30 dp down: 22 dp above the bar, then 8 dp of the
 * bar's own foot and the title block's blank top (its 48 dp touch height centres a 24 dp line) leave a deliberate
 * ~16 dp from the bar to the title. Was 26 dp trimmed (22 dp row): the bar ended 8 dp over the title, cramped (owner).
 */
private val HANDLE_TRIM = 18.dp
private val SHEET_HANDLE = 48.dp - HANDLE_TRIM

/** What sits over the navigation bar is kept this far clear of it, the gesture bar included. */
private val SHEET_FOOT = 8.dp

/** Between the card's rows. */
private val ROW_GAP = 12.dp

/**
 * The +365 player as Material's standard bottom sheet (owner: native over
 * hand-made): the mini at its peek, the card when open, no scrim, so the text
 * stays live under both; it can't be swiped away, only ✕ closes it. A drag
 * that settles on the other height tells the page; the page's `collapsed`
 * (the reader scrolling the text, or the web's own) moves the sheet without an echo,
 * and not under the reader's finger.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PodcastSheet(
    chrome: ChromeController,
    state: ChromeState,
    podcast: PodcastState,
    enabled: Boolean,
) {
    val density = LocalDensity.current
    val sheetState = rememberStandardBottomSheetState(podcastSheetValue(podcast.collapsed), skipHiddenState = true)
    var touching by remember { mutableStateOf(false) }
    LaunchedEffect(podcast.collapsed) {
        val target = podcastSheetValue(podcast.collapsed)
        // A drag in progress settles where the reader leaves it, and says so itself.
        if (touching || sheetState.currentValue == target) return@LaunchedEffect
        if (podcast.collapsed) sheetState.partialExpand() else sheetState.expand()
    }
    val webCollapsed by rememberUpdatedState(podcast.collapsed)
    LaunchedEffect(sheetState) {
        // At rest with no finger on it: the page's own change has settled equal
        // to it, a drag has asked for its height, and a page change dropped
        // under a finger is answered with where the sheet stayed.
        snapshotFlow { Triple(sheetState.currentValue, sheetState.targetValue, touching) }.collect { (current, target, finger) ->
            if (finger || current != target) return@collect
            podcastSheetAction(current == SheetValue.PartiallyExpanded, webCollapsed)?.let(chrome::send)
        }
    }
    val device by rememberOutputDeviceName()
    val navigation = WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)
    val peek = BarMetrics.podcastMini.dp + navigation.asPaddingValues().calculateBottomPadding()
    var layout by remember { mutableIntStateOf(0) }
    var content by remember { mutableIntStateOf(0) }
    val sheetTop = { runCatching { sheetState.requireOffset() }.getOrNull() }
    val open = {
        sheetTop()?.let { top ->
            with(density) { podcastSheetOpen(layout - top, peek.toPx(), SHEET_HANDLE.toPx() + content) }
        } ?: if (podcast.collapsed) 0f else 1f
    }
    val cardShown by remember { derivedStateOf { open() > 0.5f } }
    val sheetWidth = BottomSheetDefaults.SheetMaxWidth
    Box(Modifier.fillMaxSize().onSizeChanged { layout = it.height }) {
        BottomSheetScaffold(
            sheetContent = {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .watchFinger { touching = it }
                        .onSizeChanged { content = it.height }
                        .windowInsetsPadding(navigation.union(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)))
                        .padding(bottom = SHEET_FOOT),
                ) {
                    // One at a time, as on iOS: the mini out in the first half of the way, the card in in the second.
                    PodcastCard(
                        chrome,
                        podcast,
                        podcastTitle(state, podcast),
                        podcastMiniSpoken(state, podcast),
                        podcastTitleOpensPicker(state),
                        device,
                        enabled && cardShown,
                        cardShown,
                        Modifier
                            .fillMaxWidth()
                            .graphicsLayer { alpha = (open() * 2 - 1).coerceIn(0f, 1f) }
                            .inert(!cardShown)
                            .onSizeChanged { with(density) { chrome.onPodcastCardHeight((SHEET_HANDLE + it.height.toDp() + SHEET_FOOT).value) } },
                    )
                    if (!cardShown) {
                        PodcastMini(
                            chrome,
                            state,
                            podcast,
                            device,
                            enabled,
                            Modifier.align(Alignment.TopCenter).graphicsLayer { alpha = (1 - open() * 2).coerceIn(0f, 1f) },
                        )
                    }
                }
            },
            scaffoldState = rememberBottomSheetScaffoldState(sheetState),
            sheetPeekHeight = peek,
            sheetMaxWidth = sheetWidth,
            // The arrows' colour (owner: the arrows, the mini and the card one colour).
            sheetContainerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            sheetDragHandle = {
                // The whole row the handle sits in, where a grab beside the bar starts the drag too.
                Box(
                    Modifier
                        .fillMaxWidth()
                        .watchFinger { touching = it }
                        // Laid out shorter than drawn: the empty foot of the stock handle is the content's.
                        .layout { measurable, constraints ->
                            val handle = measurable.measure(constraints)
                            layout(handle.width, handle.height - HANDLE_TRIM.roundToPx()) { handle.place(0, 0) }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    BottomSheetDefaults.DragHandle()
                }
            },
            snackbarHost = {},
            // No body: the web view under the overlay is the page.
            containerColor = Color.Transparent,
            content = {},
        )
    }
}

internal enum class SideValue { Mini, Card }

/** The side sheet's handle strip, on its leading edge (a 48 dp touch width, the bar 4 dp). */
private val SIDE_HANDLE = 24.dp

/** What the heading, scrubber, transport and chips need under the cover (dp): the screen's height less this is its room. */
private val SIDE_CONTROLS_ROOM = 440
private val MIN_ART = 120.dp

/**
 * Landscape: the same player as the bottom sheet (mini, card, drag handle, ✕/🎧 rules), anchored
 * to the right edge instead of the foot (owner). Tucked, a vertical strip (⏮ ▶ ⏭ top to bottom,
 * the progress a thin line down its side, the handle on its left edge) centred on the content area;
 * dragging it, or its handle, leftwards opens the card as a right-hand side sheet, as tall as its
 * content (owner) and centred like the strip, which a drag right, or a tap on the handle, tucks again. The page leaves what it takes on
 * the right (ChromeInsets.right: the strip's width, the card's), so nothing covers the text. As
 * the sheet, it follows the page's `collapsed` without an echo, and not under a finger. The
 * strip has no label (TalkBack still hears what plays); a plan day's line is in the card.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun PodcastSidePanel(
    chrome: ChromeController,
    state: ChromeState,
    podcast: PodcastState,
    enabled: Boolean,
) {
    val density = LocalDensity.current
    val device by rememberOutputDeviceName()
    val side = chrome.podcastSide
    val miniWidth = podcastSideMini(side)
    val travel = with(density) { (side - miniWidth).dp.toPx() }
    val dragState = remember { AnchoredDraggableState(if (podcast.collapsed) SideValue.Mini else SideValue.Card) }
    // Left is negative: the sheet grows as the offset goes from 0 (mini) to -travel (card).
    val anchors = DraggableAnchors { SideValue.Mini at 0f; SideValue.Card at -travel }
    SideEffect { dragState.updateAnchors(anchors) }
    var touching by remember { mutableStateOf(false) }
    LaunchedEffect(podcast.collapsed) {
        val target = if (podcast.collapsed) SideValue.Mini else SideValue.Card
        if (touching || dragState.currentValue == target) return@LaunchedEffect
        dragState.animateTo(target)
    }
    val webCollapsed by rememberUpdatedState(podcast.collapsed)
    LaunchedEffect(dragState) {
        snapshotFlow { Triple(dragState.currentValue, dragState.targetValue, touching) }.collect { (current, target, finger) ->
            if (finger || current != target) return@collect
            podcastSheetAction(current == SideValue.Mini, webCollapsed)?.let(chrome::send)
        }
    }
    val open = {
        val offset = dragState.offset
        if (offset.isNaN()) (if (podcast.collapsed) 0f else 1f) else (-offset / travel.coerceAtLeast(1f)).coerceIn(0f, 1f)
    }
    val cardShown by remember { derivedStateOf { open() > 0.5f } }
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    val toggle = { scope.launch { dragState.animateTo(if (dragState.targetValue == SideValue.Card) SideValue.Mini else SideValue.Card) } }
    val navigation = WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)
    val foot = navigation.asPaddingValues().calculateBottomPadding()
    val top = chrome.insets.top.dp
    val showsClose = miniShowsClose(state, podcast)
    // ⏮ ▶ ⏭ (✕), a 48 dp button each, in the strip's air.
    val miniHeight = 16.dp + 48.dp * (if (showsClose) 4 else 3)
    val cardWidth = side.dp - SIDE_HANDLE
    // The card the lock screen carries, drawn once and kept (CoverArt): none on a short screen, where the controls come first.
    val context = LocalContext.current
    val spec = podcast.art ?: chrome.podcastArt
    val screenHeight = LocalConfiguration.current.screenHeightDp
    val artSide = minOf(cardWidth - 32.dp, (screenHeight - SIDE_CONTROLS_ROOM).dp)
    val bitmap by produceState<android.graphics.Bitmap?>(spec?.let { CoverArt.cached(it)?.full }, spec) {
        value = spec?.let { s ->
            CoverArt.cached(s)?.full ?: kotlinx.coroutines.suspendCancellableCoroutine<android.graphics.Bitmap?> { k -> CoverArt.render(context, s) { k.resume(it?.full) } }
        }
    }
    val showsArt = artSide >= MIN_ART
    val art: ImageBitmap? = remember(bitmap) { bitmap?.asImageBitmap() }
    // The card's content, for the height the sheet opens to; the strip's until it is known.
    var cardHeight by remember { mutableIntStateOf(0) }
    Box(Modifier.fillMaxSize().padding(top = top, end = chrome.systemRight.dp)) {
        Surface(
            modifier = Modifier
                // Centred on the content area under the bar (bottom-right read worse beside a column of text).
                .align(Alignment.CenterEnd)
                .layout { measurable, constraints ->
                    // Grows from the strip to the card's height, by the drag.
                    val fraction = open()
                    val width = (miniWidth.dp.toPx() + travel * fraction).roundToInt()
                    val full = cardHeight.coerceIn(miniHeight.roundToPx(), constraints.maxHeight.coerceAtLeast(miniHeight.roundToPx()))
                    val height = (miniHeight.roundToPx() + (full - miniHeight.roundToPx()) * fraction).roundToInt()
                    val placeable = measurable.measure(Constraints.fixed(width, height))
                    layout(width, height) { placeable.place(0, 0) }
                }
                .anchoredDraggable(dragState, Orientation.Horizontal, enabled = enabled)
                .watchFinger { touching = it },
            shape = RoundedCornerShape(topStart = 16.dp, bottomStart = 16.dp),
            // The arrows' colour, as the sheet's (owner).
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
        ) {
            Box(Modifier.fillMaxSize()) {
                // First for TalkBack, as the sheet's; zIndex over the card and the mini, which are as wide as the sheet.
                // The handle: vertical, on the leading edge, where the side sheet's sits.
                Box(
                    Modifier
                        .align(Alignment.CenterStart)
                        .zIndex(1f)
                        .width(SIDE_HANDLE)
                        .fillMaxHeight()
                        .clickable(enabled = enabled, onClickLabel = if (cardShown) "Reduzir o leitor" else "Mostrar o leitor", role = Role.Button) { view.tap(); toggle() }
                        .semantics { contentDescription = if (cardShown) "Reduzir o leitor" else "Mostrar o leitor" },
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.size(width = 4.dp, height = 48.dp).background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f), RoundedCornerShape(2.dp)))
                }
                // Laid out at its full width, aligned to the end: it reveals as the sheet opens rather than reflowing.
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .wrapContentWidth(Alignment.End, unbounded = true)
                        .width(cardWidth),
                ) {
                    // Only as tall as its content (owner), which scrolls where the screen is shorter.
                    Column(Modifier.verticalScroll(rememberScrollState()).padding(vertical = 12.dp).onSizeChanged { cardHeight = it.height + with(density) { 24.dp.roundToPx() } }, horizontalAlignment = Alignment.CenterHorizontally) {
                        // The lock screen's card, as wide as the sheet allows; dropped first where the screen is short.
                        if (showsArt) {
                            // Its room is held while the card is drawn (the session tells it once audio is loaded), so the sheet doesn't grow.
                            val frame = Modifier
                                .padding(horizontal = 16.dp)
                                .padding(bottom = 8.dp)
                                .size(artSide)
                                .clip(RoundedCornerShape(12.dp))
                                .graphicsLayer { alpha = (open() * 2 - 1).coerceIn(0f, 1f) }
                            if (art != null) Image(art, contentDescription = null, modifier = frame)
                            else Box(frame.background(MaterialTheme.colorScheme.surfaceContainerHighest))
                        }
                        // One at a time, as the sheet: the mini out in the first half of the way, the card in in the second.
                        // Always composed, so the sheet knows its height before it opens.
                        PodcastCard(
                            chrome,
                            podcast,
                            podcastTitle(state, podcast),
                            if (showsArt) podcastTitle(state, podcast) else podcastMiniSpoken(state, podcast),
                            // With the cover, what plays is named under it, as a now-playing card does (owner).
                            podcastTitleOpensPicker(state) && !showsArt,
                            device,
                            enabled && cardShown,
                            cardShown,
                            Modifier
                                .fillMaxWidth()
                                .graphicsLayer { alpha = (open() * 2 - 1).coerceIn(0f, 1f) }
                                .inert(!cardShown),
                            stacked = true,
                        )
                    }
                }
                if (!cardShown) {
                    PodcastMiniStrip(
                        chrome,
                        state,
                        podcast,
                        device,
                        enabled,
                        showsClose,
                        Modifier
                            .align(Alignment.TopEnd)
                            .wrapContentWidth(Alignment.End, unbounded = true)
                            // The whole strip, handle included: its buttons centred on what's seen (owner).
                            .width(miniWidth.dp)
                            .graphicsLayer { alpha = (1 - open() * 2).coerceIn(0f, 1f) },
                    )
                }
            }
        }
    }
}

/**
 * The strip beside the text: ⏮ ▶/⏸ ⏭ (✕ where the mini had one), centred, with the progress a thin
 * line down its right edge. Tapping beside the buttons opens the card, as the mini's sides do.
 */
@Composable
private fun PodcastMiniStrip(
    chrome: ChromeController,
    state: ChromeState,
    podcast: PodcastState,
    device: String?,
    enabled: Boolean,
    showsClose: Boolean,
    modifier: Modifier,
) {
    val canPlay = enabled && podcast.canPlay
    val spokenTitle = podcastMiniSpoken(state, podcast)
    val toggleLabel = if (canPlay) "${podcastToggleLabel(podcast)}, $spokenTitle" else "Mostrar os controlos, $spokenTitle"
    val view = LocalView.current
    val toggle = { view.tap(); if (canPlay) chrome.send("podcast-toggle") else if (enabled) chrome.send("show-bars") }
    val icon = if (podcast.playing) R.drawable.ic_pause_filled else R.drawable.ic_play_arrow_filled
    val track = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f)
    val fill = MaterialTheme.colorScheme.primary
    val fraction = podcastProgress(podcast.elapsed, podcast.length)
    Box(
        modifier
            .fillMaxHeight()
            .clickable(enabled = enabled, role = Role.Button) { chrome.send("podcast-expand") }
            .semantics { contentDescription = "Mostrar o leitor, $spokenTitle${device?.let { ", a tocar em $it" }.orEmpty()}" },
    ) {
        Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
            SkipButton(chrome, podcast, enabled, next = false)
            Box(contentAlignment = Alignment.Center) {
                IconButton(onClick = toggle, modifier = Modifier.semantics { contentDescription = toggleLabel }.loadingState(podcast.loading)) {
                    Icon(painterResource(icon), contentDescription = null)
                }
                if (podcast.loading) LoadingRing(46.dp, 2.5.dp, LocalContentColor.current, Modifier.matchParentSize())
            }
            SkipButton(chrome, podcast, enabled, next = true)
            if (showsClose) {
                IconButton(onClick = { if (enabled) { view.tap(); chrome.send("podcast-close") } }) {
                    Icon(painterResource(R.drawable.ic_close), contentDescription = podcastCloseLabel(podcast))
                }
            }
        }
        // The progress, top to bottom: decoration, the card has the scrubber.
        Box(
            Modifier
                .align(Alignment.CenterEnd)
                .padding(end = 6.dp, top = 12.dp, bottom = 12.dp)
                .width(2.dp)
                .fillMaxHeight()
                .background(track)
                .clearAndSetSemantics {},
            contentAlignment = Alignment.TopCenter,
        ) {
            Box(Modifier.fillMaxWidth().fillMaxHeight(fraction).background(fill))
        }
    }
}

/** Tells whether a finger is down here, taking nothing from the sheet's own drag. */
private fun Modifier.watchFinger(onTouch: (Boolean) -> Unit) = pointerInput(Unit) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        onTouch(true)
        try {
            do {
                val event = awaitPointerEvent(PointerEventPass.Initial)
            } while (event.changes.any { it.pressed })
        } finally {
            onTouch(false)
        }
    }
}

internal enum class MiniPart { Passage, Previous, Toggle, Next, Close }

/** The mini row, left to right: the owner's to choose, here alone. */
internal val MINI_ORDER = listOf(MiniPart.Passage, MiniPart.Previous, MiniPart.Toggle, MiniPart.Next, MiniPart.Close)

/**
 * The sheet at its peek, in [MINI_ORDER]: [passage • device] ⏮ ▶/⏸ ⏭ ✕, where the passage
 * opens the card and ⏮ ⏭ are the card's (owner), with the progress along
 * its foot.
 */
@Composable
private fun PodcastMini(
    chrome: ChromeController,
    state: ChromeState,
    podcast: PodcastState,
    device: String?,
    enabled: Boolean,
    modifier: Modifier,
) {
    val canPlay = enabled && podcast.canPlay
    val title = podcastTitle(state, podcast)
    val spokenTitle = podcastMiniSpoken(state, podcast)
    val toggleLabel = if (canPlay) "${podcastToggleLabel(podcast)}, $spokenTitle" else "Mostrar os controlos, $spokenTitle"
    // Nothing to play yet (the next chapter's episode still loading): the
    // bars instead, as on iOS, rather than a ▶ that does nothing.
    val view = LocalView.current
    val toggle = { view.tap(); if (canPlay) chrome.send("podcast-toggle") else if (enabled) chrome.send("show-bars") }
    val icon = if (podcast.playing) R.drawable.ic_pause_filled else R.drawable.ic_play_arrow_filled
    val opensCard = Modifier
        .heightIn(min = 48.dp)
        .clip(RoundedCornerShape(percent = 50))
        .clickable(enabled = enabled, role = Role.Button) { chrome.send("podcast-expand") }
        .semantics { contentDescription = "Mostrar o leitor, $spokenTitle${device?.let { ", a tocar em $it" }.orEmpty()}" }
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.padding(horizontal = 8.dp).height(54.dp), verticalAlignment = Alignment.CenterVertically) {
            MINI_ORDER.forEach { part ->
                when (part) {
                    MiniPart.Passage -> Row(
                        Modifier
                            .weight(1f)
                            .then(opensCard)
                            .padding(start = 12.dp, end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(title, style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    MiniPart.Previous -> SkipButton(chrome, podcast, enabled, next = false)
                    MiniPart.Toggle -> Box(contentAlignment = Alignment.Center) {
                        IconButton(onClick = toggle, modifier = Modifier.semantics { contentDescription = toggleLabel }.loadingState(podcast.loading)) {
                            Icon(painterResource(icon), contentDescription = null)
                        }
                        if (podcast.loading) LoadingRing(46.dp, 2.5.dp, LocalContentColor.current, Modifier.matchParentSize())
                    }
                    MiniPart.Next -> SkipButton(chrome, podcast, enabled, next = true)
                    MiniPart.Close -> {
                        if (miniShowsClose(state, podcast)) {
                            IconButton(onClick = { if (enabled) { view.tap(); chrome.send("podcast-close") } }) {
                                Icon(painterResource(R.drawable.ic_close), contentDescription = podcastCloseLabel(podcast))
                            }
                        }
                    }
                }
            }
        }
        LinearProgressIndicator(
            progress = { podcastProgress(podcast.elapsed, podcast.length) },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(2.dp).clearAndSetSemantics {},
            drawStopIndicator = {},
        )
    }
}
