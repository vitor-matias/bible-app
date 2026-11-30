package org.capuchinhos.biblia.chrome

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.material3.DropdownMenu
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import androidx.compose.ui.unit.dp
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
    // "1,2×", with the decimal comma, as the web's (the slider has every tenth).
    NumberFormat.getNumberInstance(Locale.forLanguageTag("pt-PT")).apply { maximumFractionDigits = 2 }.format(rate) + "×"

/**
 * The +365 player, a card in the chapter arrows' place while the reader
 * listens: the room it frees is the point. The passage (still opening the
 * picker) with what plays beside it, the scrubber, then
 * [⇅ or ✕] ⏮ ↺15 ▶ ↻15 ⏭ [1×], where ⏮ ⏭ step through the episode's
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
    enabled: Boolean,
    modifier: Modifier = Modifier,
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
    LaunchedEffect(podcast.elapsed, podcast.running, podcast.rate) {
        if (dragging == null) {
            base = podcast.elapsed
            since = System.nanoTime()
            now = since
        }
    }
    LaunchedEffect(podcast.running) {
        while (podcast.running) {
            delay(250)
            now = System.nanoTime()
        }
    }
    val position = dragging?.toDouble()
        ?: podcastPosition(base, (now - since).coerceAtLeast(0) / 1e9, podcast.rate, length, podcast.running)

    val short = LocalConfiguration.current.screenHeightDp < 480
    Surface(
        modifier = modifier,
        shape = MaterialTheme.shapes.extraLarge,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        tonalElevation = 3.dp,
        shadowElevation = 3.dp,
    ) {
        Column(Modifier.padding(horizontal = 8.dp, vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Header(chrome, passage, passageAccessibility, podcast.context, podcast.sticky, enabled)
            val scrubber = @Composable { rowModifier: Modifier ->
                Row(rowModifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val style = MaterialTheme.typography.labelSmall
                    val color = MaterialTheme.colorScheme.onSurfaceVariant
                    // The slider says both to TalkBack: "1:03 de 3:44".
                    Text(podcastClock(position), style = style, color = color, modifier = Modifier.clearAndSetSemantics {})
                    Slider(
                        value = if (length > 0) position.toFloat() else 0f,
                        onValueChange = { dragging = it },
                        onValueChangeFinished = {
                            dragging?.let { seconds ->
                                base = seconds.toDouble()
                                since = System.nanoTime()
                                now = since
                                chrome.podcastSeek(seconds.toDouble())
                            }
                            dragging = null
                        },
                        valueRange = 0f..(if (length > 0) length.toFloat() else 1f),
                        enabled = seekable,
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 12.dp)
                            .semantics {
                                contentDescription = "Posição no +365"
                                stateDescription = "${podcastClock(position)} de ${podcastClock(length)}"
                            },
                    )
                    Text(
                        "−" + podcastClock(if (length > 0) length - position else 0.0),
                        style = style,
                        color = color,
                        modifier = Modifier.clearAndSetSemantics {},
                    )
                }
            }
            val leading = @Composable {
                if (podcast.canScroll) {
                    BarButton(R.drawable.ic_swap_vert, "Deslocar o texto em vez de ouvir", enabled) {
                        chrome.send("podcast-scroll")
                    }
                } else if (podcast.canClose) {
                    // A day ends unread; a chapter's player just closes.
                    BarButton(R.drawable.ic_close, if (podcast.inPlan) "Terminar" else "Fechar o leitor", enabled) {
                        chrome.send("podcast-close")
                    }
                }
            }
            // 40 dp buttons, so six and play fit a 360 dp phone (296 dp);
            // Compose still takes a touch up to 48 dp around each.
            CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides 0.dp) {
                if (short) {
                    // A phone on its side: the buttons and the scrubber in one row,
                    // a third of the card's height back to the text (blind playtest:
                    // it covered ~60% of it).
                    Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        leading()
                        Transport(chrome, podcast, enabled)
                        scrubber(Modifier.weight(1f))
                        Speed(chrome, podcast, enabled)
                    }
                } else {
                    scrubber(Modifier)
                    Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        // Equal ends, so play stays in the card's middle whatever they hold.
                        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) { leading() }
                        Transport(chrome, podcast, enabled)
                        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                            Speed(chrome, podcast, enabled)
                        }
                    }
                }
            }
        }
    }
}

/**
 * The passage, centred on the card, opening the picker as the bar's title
 * does; what plays hangs off its right ("· +365 · Dia 6"), and gives way
 * first where the room runs out.
 */
@Composable
private fun Header(chrome: ChromeController, passage: String, spoken: String, context: String?, sticky: Boolean?, enabled: Boolean) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        // Top left, across from what plays: the audio locked to the reading.
        Box(Modifier.weight(1f)) {
            if (sticky != null) {
                IconToggleButton(
                    checked = sticky,
                    onCheckedChange = { chrome.send("podcast-sticky") },
                    enabled = enabled,
                    colors = IconButtonDefaults.iconToggleButtonColors(checkedContainerColor = MaterialTheme.colorScheme.secondaryContainer),
                    modifier = Modifier.align(Alignment.CenterStart).semantics { role = Role.Switch },
                ) {
                    Icon(
                        painterResource(if (sticky) R.drawable.ic_lock else R.drawable.ic_lock_open),
                        contentDescription = "O áudio segue a leitura",
                    )
                }
            }
        }
        Box(
            Modifier
                .clip(MaterialTheme.shapes.small)
                .clickable(enabled = enabled, role = Role.Button) { chrome.endPassageHint(); chrome.send("passage") }
                .clearAndSetSemantics {
                    contentDescription = spoken
                    role = Role.Button
                    onClick(label = "Escolher livro e capítulo") { chrome.endPassageHint(); chrome.send("passage"); true }
                }
                // Android's touch target, however short the text.
                .heightIn(min = 48.dp)
                .padding(horizontal = 8.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(passage, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) {
                context?.let {
                    Text(
                        "· $it",
                        Modifier.semantics { contentDescription = it },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            // ⌄ tucks the card into its pill: the text takes its room back.
            IconButton(onClick = { chrome.send("podcast-collapse") }, enabled = enabled) {
                Icon(painterResource(R.drawable.ic_expand_more), contentDescription = "Esconder o leitor do +365")
            }
        }
    }
}

/**
 * ⏮ ↺15 ▶/⏸ ↻15 ⏭: ⏮ and ⏭ always both show, so play stays in the middle;
 * one with nowhere to go is disabled, not gone.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun Transport(chrome: ChromeController, podcast: PodcastState, enabled: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        BarButton(R.drawable.ic_skip_previous_filled, podcast.previousLabel ?: "Anterior", enabled && podcast.previousLabel != null) {
            chrome.send("podcast-previous")
        }
        BarButton(R.drawable.ic_replay_15, "Recuar 15 segundos", enabled && podcast.loaded) { chrome.podcastSkip(-15) }
        val canPress = enabled && (podcast.playing || podcast.canPlay)
        FilledIconButton(
            onClick = { chrome.send("podcast-toggle") },
            enabled = canPress,
            shapes = IconButtonDefaults.shapes(),
            modifier = Modifier.size(56.dp),
        ) {
            Icon(
                painterResource(if (podcast.playing) R.drawable.ic_pause_filled else R.drawable.ic_play_arrow_filled),
                contentDescription = podcastToggleLabel(podcast),
            )
        }
        BarButton(R.drawable.ic_forward_15, "Avançar 15 segundos", enabled && podcast.loaded) { chrome.podcastSkip(15) }
        BarButton(R.drawable.ic_skip_next_filled, podcast.nextLabel ?: "Seguinte", enabled && podcast.nextLabel != null) {
            chrome.send("podcast-next")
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
    Box {
        TextButton(
            onClick = { open = true },
            enabled = enabled,
            contentPadding = PaddingValues(horizontal = 4.dp),
            colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.onSurface),
            modifier = Modifier
                .height(40.dp)
                .semantics {
                    contentDescription = "Velocidade do +365"
                    stateDescription = podcast.rateAccessibilityLabel
                },
        ) {
            Text(podcastSpeedTitle(podcast.rate), maxLines = 1, softWrap = false, modifier = Modifier.clearAndSetSemantics {})
        }
    }
    // A bottom sheet, as Material has a player's supplementary choices (owner: not a card over the card).
    if (open) SpeedSheet(chrome, podcast.rate) { open = false }
}

/** The speed's bottom sheet: the player's, and the +365 page's (its web player). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SpeedSheet(chrome: ChromeController, rate: Double, onDismiss: () -> Unit) {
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
                            Text(podcastSpeedTitle(preset.toDouble()).removeSuffix("×"), maxLines = 1, softWrap = false)
                        }
                    }
                }
                Slider(
                    value = chosen,
                    onValueChange = { chosen = snapSpeed(it) },
                    onValueChangeFinished = { chrome.podcastRate(chosen.toDouble()) },
                    valueRange = MIN_SPEED..MAX_SPEED,
                    // Snapped to tenths as it moves; no stop dots along the track (owner: cluttered).
                    modifier = Modifier.semantics {
                        contentDescription = "Velocidade do +365"
                        stateDescription = podcastSpeedTitle(chosen.toDouble())
                    },
                )
                Row(Modifier.fillMaxWidth()) {
                    Text(podcastSpeedTitle(MIN_SPEED.toDouble()), style = MaterialTheme.typography.labelSmall, modifier = Modifier.weight(1f))
                    Text(podcastSpeedTitle(MAX_SPEED.toDouble()), style = MaterialTheme.typography.labelSmall)
                }
            }
        }
    }
}

internal const val MIN_SPEED = 0.5f
internal const val MAX_SPEED = 2f
internal const val SPEED_STEPS = 14

/** The speeds offered a tap each, as the web's (SPEED_PRESETS). */
internal val SPEED_PRESETS = listOf(0.8f, 1f, 1.2f, 1.5f, 2f)

/** [speed] on the slider's tenths, within its ends. */
internal fun snapSpeed(speed: Float): Float =
    (kotlin.math.round(speed * 10) / 10).coerceIn(MIN_SPEED, MAX_SPEED)

/**
 * Paused with the bars away, the card goes with them and leaves this in the
 * arrows' row: "▶ Génesis 12", which resumes.
 */
@Composable
internal fun PodcastMini(chrome: ChromeController, state: ChromeState, enabled: Boolean) {
    val podcast = state.podcast
    val canPlay = enabled && podcast?.canPlay == true
    val playing = podcast?.playing == true
    val toggleLabel = if (canPlay) "${podcast?.let { podcastToggleLabel(it) }}, ${state.passageAccessibilityLabel}" else "Mostrar os controlos, ${state.passageAccessibilityLabel}"
    // Nothing to play yet (the next chapter's episode still loading): the
    // bars instead, as on iOS, rather than a ▶ that does nothing.
    val toggle = { if (canPlay) chrome.send("podcast-toggle") else if (enabled) chrome.send("show-bars") }
    val icon = if (playing) R.drawable.ic_pause_filled else R.drawable.ic_play_arrow_filled
    if (podcast?.collapsed == true) {
        // Tucked by its ⌄: one pill, ▶/⏸ and ⌃, between the chapter arrows
        // (24dp in, 56dp wide, and a gap).
        Surface(
            shape = RoundedCornerShape(percent = 50),
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface,
            shadowElevation = 1.dp,
            modifier = Modifier.padding(horizontal = 72.dp).heightIn(min = 56.dp),
        ) {
            Row(Modifier.padding(horizontal = 4.dp).heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = toggle, modifier = Modifier.semantics { contentDescription = toggleLabel }) {
                    Icon(painterResource(icon), contentDescription = null)
                }
                // No passage: the page's top shows it (owner). A thin divider:
                // two buttons, not one.
                VerticalDivider(Modifier.height(20.dp), color = MaterialTheme.colorScheme.outlineVariant)
                IconButton(onClick = { if (enabled) chrome.send("podcast-expand") }) {
                    Icon(painterResource(R.drawable.ic_expand_less), contentDescription = "Mostrar o leitor do +365")
                }
            }
        }
    }
}
