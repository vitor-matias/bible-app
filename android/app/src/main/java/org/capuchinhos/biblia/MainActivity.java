package org.capuchinhos.biblia;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import org.capuchinhos.biblia.chrome.NativeChromePlugin;

public class MainActivity extends BridgeActivity {

    /** Must match appConfig.domain, which AppComponent routes app URLs for. */
    private static final String SITE_HOST = "biblia.capuchinhos.org";

    /**
     * The first WebView that reports the system bars as safe areas, from which
     * Capacitor's SystemBars lets the page draw under them
     * (SystemBars.WEBVIEW_VERSION_WITH_SAFE_AREA_FIX).
     */
    private static final int EDGE_TO_EDGE_WEBVIEW_VERSION = 140;

    /** True while a recreated activity runs super.onCreate. */
    private boolean restoring;

    /** The system font size the page was last told. */
    private float fontScale;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Only a fresh launch: a recreated activity would replay the share.
        restoring = savedInstanceState != null;
        if (!restoring) {
            setIntent(toShareTargetIntent(getIntent()));
        }
        // The bars and sheets, drawn natively over the web view.
        registerPlugin(NativeChromePlugin.class);
        registerAsceticMode();
        SplashScreen systemSplash = SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        SplashView.show(this, systemSplash);
        restoring = false;
        fontScale = getResources().getConfiguration().fontScale;
    }

    /**
     * A new system font size leaves the activity as it is (manifest), so the
     * page stays where it was; the web view, which only reads the size when it
     * is made, is told here.
     */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Rotating and the like come here too.
        if (bridge != null && newConfig.fontScale != fontScale) {
            fontScale = newConfig.fontScale;
            bridge.getWebView().getSettings().setTextZoom(Math.round(newConfig.fontScale * 100));
            // The page read the size once, at launch.
            bridge.triggerWindowJSEvent("systemtextzoom", "{\"zoom\":" + newConfig.fontScale + "}");
        }
    }

    /** «Modo ascético», where the build has it (src/ascetic). */
    private void registerAsceticMode() {
        try {
            registerPlugin(Class.forName("org.capuchinhos.biblia.ascetic.AsceticModePlugin").asSubclass(Plugin.class));
        } catch (ClassNotFoundException e) {
            // A build without it.
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        // BridgeActivity.load() passes getIntent() here from inside onCreate.
        // When restoring, that is the launch intent, already handled, which
        // the App plugin would emit again as appUrlOpen.
        if (restoring) {
            return;
        }
        super.onNewIntent(toShareTargetIntent(intent));
    }

    @Override
    protected void load() {
        // Older WebViews (all of Android 8 and 9's) get the page laid out
        // between the system bars, over the window background, which
        // SystemBars repaints from the theme on every style change: white
        // under the status bar's light icons. Brown before the plugins load.
        if (webViewMajorVersion() < EDGE_TO_EDGE_WEBVIEW_VERSION) {
            getTheme().applyStyle(R.style.ThemeOverlay_App_HeaderWindow, true);
        }
        super.load();
    }

    /** The system WebView's major version, or 0 if unknown. */
    private static int webViewMajorVersion() {
        PackageInfo webView = WebView.getCurrentWebViewPackage();
        if (webView == null || webView.versionName == null) {
            return 0;
        }
        try {
            return Integer.parseInt(webView.versionName.split("\\.")[0]);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /**
     * Rewrites a text share (ACTION_SEND) into the URL the PWA receives from
     * its manifest share_target, https://SITE_HOST/?text=…&title=…, as a VIEW
     * intent. Capacitor's App plugin emits VIEW intents as `appUrlOpen` (and
     * holds a launch one until a listener exists), so the web code handles
     * shares the same way on every platform. Other intents pass through.
     */
    static Intent toShareTargetIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) {
            return intent;
        }
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        CharSequence title = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
        if (text == null && title == null) {
            return intent;
        }

        Uri.Builder uri = new Uri.Builder().scheme("https").authority(SITE_HOST).path("/");
        if (text != null) {
            uri.appendQueryParameter("text", text.toString());
        }
        if (title != null) {
            uri.appendQueryParameter("title", title.toString());
        }
        return new Intent(Intent.ACTION_VIEW, uri.build());
    }
}
