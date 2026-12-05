package com.titans.accidiox;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashMap;
import java.util.Map;

/**
 * Lets the app's screens start and stop the background crash guard and hear when it fires.
 * During a ride it also carries the "Hey Ridey" voice loop that runs in the service: every
 * phrase heard comes to the screens as a "heard" event {text, final}, and the screens pause
 * the loop while the app talks or uses the microphone itself.
 */
@CapacitorPlugin(
    name = "CrashGuard",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class CrashGuardPlugin extends Plugin {

    /** True while the app is on screen; the service only raises a notification when it isn't. */
    static volatile boolean foreground = false;

    private BroadcastReceiver receiver;
    private final Handler main = new Handler(Looper.getMainLooper());
    // pauseVoice calls waiting for the service to confirm (main thread only).
    private final Map<Integer, PluginCall> pendingPauses = new HashMap<>();
    private int nextAck = 1;

    @Override
    public void load() {
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                String a = i.getAction();
                if (CrashGuardService.ACTION_HEARD.equals(a)) heard(i);
                else if (CrashGuardService.ACTION_VOICE_STATE.equals(a)) voiceState(i);
                else deliver(i);
            }
        };
        IntentFilter filter = new IntentFilter(CrashGuardService.ACTION_CRASH);
        filter.addAction(CrashGuardService.ACTION_HEARD);
        filter.addAction(CrashGuardService.ACTION_VOICE_STATE);
        ContextCompat.registerReceiver(getContext(), receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        // Opened by tapping the crash alert while the app was closed.
        if (getActivity() != null) deliver(getActivity().getIntent());
    }

    private void deliver(Intent i) {
        if (i == null || !i.hasExtra(CrashGuardService.EXTRA_TILT)) return;
        JSObject d = new JSObject();
        d.put("tiltDeg", i.getIntExtra(CrashGuardService.EXTRA_TILT, 90));
        d.put("heldSeconds", i.getIntExtra(CrashGuardService.EXTRA_HELD, 10));
        i.removeExtra(CrashGuardService.EXTRA_TILT);
        notifyListeners("crash", d, true);
    }

    /** A phrase from the ride voice loop. Not kept for later: a stale "Hey Ridey" is useless. */
    private void heard(Intent i) {
        String text = i.getStringExtra(CrashGuardService.EXTRA_TEXT);
        if (text == null) return;
        JSObject d = new JSObject();
        d.put("text", text);
        d.put("final", i.getBooleanExtra(CrashGuardService.EXTRA_FINAL, false));
        notifyListeners("heard", d, false);
    }

    private void voiceState(Intent i) {
        int ack = i.getIntExtra(CrashGuardService.EXTRA_ACK, 0);
        // The service has cancelled the recognizer; give it a moment to let go of the mic.
        if (ack != 0) main.postDelayed(() -> finishPause(ack), 250);
        JSObject d = new JSObject();
        d.put("active", i.getBooleanExtra("enabled", false) && !i.getBooleanExtra("paused", false));
        notifyListeners("voiceState", d, false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        deliver(intent);
    }

    @Override
    protected void handleOnResume() {
        foreground = true;
    }

    @Override
    protected void handleOnPause() {
        foreground = false;
    }

    @Override
    protected void handleOnDestroy() {
        if (receiver != null) {
            try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
        }
        main.post(() -> {
            for (PluginCall c : pendingPauses.values()) c.resolve();
            pendingPauses.clear();
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "afterNotificationPermission");
            return;
        }
        startService(call);
    }

    @PermissionCallback
    private void afterNotificationPermission(PluginCall call) {
        // Detection runs either way; without the permission the alerts are just quieter.
        startService(call);
    }

    private void startService(PluginCall call) {
        boolean voice = Boolean.TRUE.equals(call.getBoolean("voice", true));
        Intent i = new Intent(getContext(), CrashGuardService.class);
        i.putExtra("tiltDeg", call.getFloat("tiltDeg", 85f));
        i.putExtra("recoveryDeg", call.getFloat("recoveryDeg", 55f));
        i.putExtra("holdMs", call.getLong("holdMs", 10_000L));
        i.putExtra("rider", call.getString("rider", "Rider"));
        i.putExtra("voice", voice);
        i.putExtra("language", call.getString("language", "en-IN"));
        try {
            // Must be called while the app is on screen: Android only lets a foreground
            // service use the microphone if it was started from the visible app.
            ContextCompat.startForegroundService(getContext(), i);
            JSObject r = new JSObject();
            // Whether the voice loop will be tried (the microphone is allowed); see isVoiceActive.
            r.put("voice", voice && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not start crash detection: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), CrashGuardService.class));
        call.resolve();
    }

    /**
     * Stops the ride voice loop listening (crash detection keeps going) and resolves once the
     * microphone has been released, so the app can speak or open the mic itself.
     */
    @PluginMethod
    public void pauseVoice(PluginCall call) {
        main.post(() -> {
            if (!CrashGuardService.running) {
                call.resolve();
                return;
            }
            int ack = nextAck++;
            pendingPauses.put(ack, call);
            if (!sendToService(CrashGuardService.ACTION_PAUSE_VOICE, ack)) {
                finishPause(ack);
                return;
            }
            // In case the confirmation never comes back, don't leave the app waiting.
            main.postDelayed(() -> finishPause(ack), 1500);
        });
    }

    /** Starts the ride voice loop listening again after pauseVoice. */
    @PluginMethod
    public void resumeVoice(PluginCall call) {
        main.post(() -> {
            if (CrashGuardService.running) sendToService(CrashGuardService.ACTION_RESUME_VOICE, 0);
            call.resolve();
        });
    }

    /** {active: true} while the ride voice loop is listening (running and not paused). */
    @PluginMethod
    public void isVoiceActive(PluginCall call) {
        JSObject r = new JSObject();
        r.put("active", CrashGuardService.voiceActive());
        call.resolve(r);
    }

    private void finishPause(int ack) {
        PluginCall c = pendingPauses.remove(ack);
        if (c != null) c.resolve();
    }

    private boolean sendToService(String action, int ack) {
        Intent i = new Intent(getContext(), CrashGuardService.class).setAction(action);
        if (ack != 0) i.putExtra(CrashGuardService.EXTRA_ACK, ack);
        try {
            // Allowed from the background too: the app has a foreground service running.
            getContext().startService(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
