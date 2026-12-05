package com.titans.accidiox;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Our own native plugin: background crash detection during a ride.
        registerPlugin(CrashGuardPlugin.class);
        // "Hey Ridey" wake word while the app is open.
        registerPlugin(WakeWordPlugin.class);
        // SMS and phone calls straight from the app (crash alerts, "call Mom").
        registerPlugin(MessengerPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Keep the page's renderer process important even when the app is not on screen, so
        // the companion can still answer "Hey Ridey" during a ride with the screen off.
        WebView wv = webView();
        if (wv != null) wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
    }

    @Override
    public void onPause() {
        super.onPause();
        keepPageRunningDuringRide();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepPageRunningDuringRide();
    }

    /**
     * During a ride the page must keep running in the background: it receives the "heard"
     * events, calls the server and plays the reply. Capacitor 9 itself never pauses the web
     * view or its timers, but pauseTimers() is process-wide and any plugin could call it, so
     * while the crash guard runs we make sure both are running.
     */
    private void keepPageRunningDuringRide() {
        if (!CrashGuardService.running) return;
        WebView wv = webView();
        if (wv == null) return;
        wv.onResume();
        wv.resumeTimers();
    }

    private WebView webView() {
        return getBridge() != null ? getBridge().getWebView() : null;
    }
}
