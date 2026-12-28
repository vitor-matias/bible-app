package org.capuchinhos.biblia.ascetic

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import java.time.LocalDate
import kotlinx.coroutines.delay
import org.capuchinhos.biblia.R
import org.capuchinhos.biblia.chrome.BibleTheme
import org.capuchinhos.biblia.chrome.isDarkTheme
import org.capuchinhos.biblia.chrome.readerTheme

/** The day's reading to choose from, in minutes; 0 is one chapter. The same as on iOS. */
private val READINGS = listOf(0, 5, 10, 15, 30, 60)

/** Draws behind the system bars, in the reader's theme: returns it. */
private fun ComponentActivity.themed(): String {
    val theme = readerTheme
    val bars = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { device ->
        val night = device.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        isDarkTheme(theme, night == Configuration.UI_MODE_NIGHT_YES)
    }
    enableEdgeToEdge(bars, bars)
    return theme
}

/** The date, kept right with the screen left open over midnight. */
@Composable
private fun today(): LocalDate {
    var today by remember { mutableStateOf(LocalDate.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1000)
            today = LocalDate.now()
        }
    }
    return today
}

class AsceticModeActivity : ComponentActivity() {
    /** Counts the returns to this screen: the permissions are given in others. */
    private var resumes by mutableIntStateOf(0)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val theme = themed()
        val mode = AsceticMode(this)
        val choices = mode.choices()
        setContent { BibleTheme(theme) { AsceticSettings(mode, choices, resumes, ::finish, ::open) } }
    }

    override fun onResume() {
        super.onResume()
        AsceticMode(this).update()
        resumes++
    }

    private fun open(settings: String) {
        val intent = Intent(settings)
        // Usage access refuses an app's own page on some versions: its list works on all.
        if (settings == Settings.ACTION_MANAGE_OVERLAY_PERMISSION) intent.data = "package:$packageName".toUri()
        startActivity(intent)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AsceticSettings(
    mode: AsceticMode,
    choices: Pair<List<InstalledApp>, List<InstalledApp>>,
    resumes: Int,
    onBack: () -> Unit,
    onOpen: (String) -> Unit,
) {
    var enabled by remember { mutableStateOf(mode.enabled) }
    var minutes by remember { mutableIntStateOf(mode.minutes) }
    var apps by remember { mutableStateOf(mode.apps) }
    val canSeeUsage = remember(resumes) { mode.canSeeUsage }
    val canCover = remember(resumes) { mode.canCover }
    var asking by remember { mutableStateOf(false) }
    // The apps are blocked without it too. Coming back here shows the notification.
    val askNotification = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    // Read again as any of what it speaks of changes.
    val status = remember(resumes, enabled, minutes, apps, today()) {
        when {
            !canSeeUsage || !canCover -> "Falta dar permissão para bloquear apps."
            apps.isEmpty() -> "Ainda não escolheu nenhuma app."
            mode.locked -> "Bloqueadas. ${mode.toRead}"
            else -> "Já leu hoje. Estão desbloqueadas até amanhã."
        }
    }
    // Google Play asks for this to be said, and accepted, before the permission.
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text("Acesso à utilização") },
            text = {
                Text(
                    "Para bloquear as apps que escolher, a Bíblia vê que app está aberta, mesmo quando não está a usar a Bíblia. Isto fica neste dispositivo: não é guardado nem enviado a ninguém.",
                )
            },
            confirmButton = {
                TextButton({
                    asking = false
                    onOpen(Settings.ACTION_USAGE_ACCESS_SETTINGS)
                }) { Text("Aceitar") }
            },
            dismissButton = { TextButton({ asking = false }) { Text("Agora não") } },
        )
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Modo ascético") },
                navigationIcon = {
                    IconButton(onBack) { Icon(painterResource(R.drawable.ic_arrow_back), "Voltar") }
                },
            )
        },
    ) { padding ->
        LazyColumn(Modifier.fillMaxSize(), contentPadding = padding) {
            item {
                // Those the first hermits took after; the text is the app's own Bible's.
                Column(Modifier.padding(16.dp).semantics(mergeDescendants = true) {}) {
                    Text(
                        "«Homens de quem o mundo não era digno, andaram vagueando pelos desertos, pelos montes, pelas grutas e pelas cavidades da terra.»",
                        style = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Serif),
                    )
                    Text("Heb 11,38", style = MaterialTheme.typography.bodySmall)
                }
            }
            item {
                ListItem(
                    headlineContent = { Text("Modo ascético") },
                    supportingContent = if (enabled) { { Text(status) } } else null,
                    trailingContent = { Switch(enabled, onCheckedChange = null) },
                    modifier = Modifier.toggleable(enabled, role = Role.Switch) {
                        enabled = it
                        mode.enabled = it
                        mode.update()
                        if (it && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            askNotification.launch(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    },
                )
            }
            if (enabled) {
                if (!canSeeUsage) {
                    item { Permission("Acesso à utilização", "Para saber que app está aberta.") { asking = true } }
                }
                if (!canCover) {
                    item { Permission("Mostrar sobre outras apps", "Para tapar as apps bloqueadas.") { onOpen(Settings.ACTION_MANAGE_OVERLAY_PERMISSION) } }
                }
                item { Heading("Leitura diária") }
                items(READINGS) { choice ->
                    ListItem(
                        headlineContent = { Text(if (choice == 0) "Um capítulo" else "$choice minutos") },
                        leadingContent = { RadioButton(choice == minutes, onClick = null) },
                        modifier = Modifier.selectable(choice == minutes, role = Role.RadioButton) {
                            minutes = choice
                            mode.minutes = choice
                        },
                    )
                }
                for ((title, group) in listOf("Sugestões" to choices.first, "Apps" to choices.second)) {
                    if (group.isEmpty()) continue
                    item { Heading(title) }
                    items(group, key = { it.id }) { app ->
                        ListItem(
                            headlineContent = { Text(app.name) },
                            leadingContent = { Checkbox(app.id in apps, onCheckedChange = null) },
                            modifier = Modifier.toggleable(app.id in apps, role = Role.Checkbox) { on ->
                                apps = if (on) apps + app.id else apps - app.id
                                mode.apps = apps
                                mode.update()
                            },
                        )
                    }
                }
            } else {
                item { Heading("Como funciona") }
                item { Step(R.drawable.ic_check, "Escolha as apps que mais distraem, como as redes sociais.") }
                item { Step(R.drawable.ic_lock, "Todos os dias, ficam bloqueadas até fazer a sua leitura da Bíblia: um capítulo ou o tempo que escolher.") }
                item { Step(R.drawable.ic_menu_book, "Depois de ler, ficam desbloqueadas até ao dia seguinte.") }
                item {
                    Text(
                        "Ao ativar, são pedidas as permissões do Android de que precisa e a de mostrar uma notificação enquanto está ativo. As apps que abre são vistas só neste dispositivo e não são guardadas. Pode desativar quando quiser.",
                        Modifier.padding(16.dp),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }
    }
}

@Composable
private fun Heading(text: String) = Text(
    text,
    Modifier.padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 8.dp).semantics { heading() },
    style = MaterialTheme.typography.titleSmall,
    color = MaterialTheme.colorScheme.primary,
)

@Composable
private fun Step(@DrawableRes icon: Int, text: String) = ListItem(
    headlineContent = { Text(text) },
    leadingContent = { Icon(painterResource(icon), contentDescription = null) },
)

@Composable
private fun Permission(name: String, why: String, onClick: () -> Unit) = ListItem(
    headlineContent = { Text(name) },
    supportingContent = { Text(why) },
    trailingContent = { Text("Permitir", color = MaterialTheme.colorScheme.primary) },
    modifier = Modifier.clickable(role = Role.Button, onClick = onClick),
)

/** What a blocked app shows instead: the reading to do, and the way to it. */
class BlockedActivity : ComponentActivity() {
    private var app by mutableStateOf("")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val theme = themed()
        app = nameOf(intent)
        val mode = AsceticMode(this)
        setContent {
            BibleTheme(theme) {
                val toRead = remember(today()) { mode.toRead }
                BackHandler(onBack = ::goHome)
                Surface(Modifier.fillMaxSize()) {
                    Column(
                        Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(32.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Icon(painterResource(R.drawable.ic_lock), contentDescription = null, Modifier.size(48.dp))
                        Text(
                            "$app: bloqueada por agora",
                            Modifier.semantics { heading() },
                            style = MaterialTheme.typography.headlineSmall,
                            textAlign = TextAlign.Center,
                        )
                        Text(toRead, textAlign = TextAlign.Center)
                        Button(onClick = ::read) { Text("Ler a Bíblia") }
                        TextButton(onClick = ::goHome) { Text("Fechar") }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent) // Read again if a rotation makes the screen anew.
        app = nameOf(intent)
    }

    /** Gone once left, so that it never outlives the block. */
    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations) finish()
    }

    private fun nameOf(intent: Intent): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(intent.getStringExtra(APP).orEmpty(), 0)).toString()
    } catch (_: android.content.pm.PackageManager.NameNotFoundException) {
        "App"
    }

    private fun read() {
        startActivity(packageManager.getLaunchIntentForPackage(packageName))
        finish()
    }

    /** Not back to the blocked app, which would only bring this up again. */
    private fun goHome() {
        startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }

    companion object {
        private const val APP = "app"

        fun intent(context: Context, app: String): Intent = Intent(context, BlockedActivity::class.java)
            .putExtra(APP, app)
            // Covered, not left by the reader: a video app would go on in picture-in-picture.
            .addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION or Intent.FLAG_ACTIVITY_NO_USER_ACTION,
            )
    }
}
