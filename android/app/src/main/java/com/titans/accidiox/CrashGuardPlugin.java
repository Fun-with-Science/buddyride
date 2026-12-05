package com.titans.accidiox;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Lets the app's screens start and stop the background crash guard and hear when it fires. */
@CapacitorPlugin(
    name = "CrashGuard",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class CrashGuardPlugin extends Plugin {

    /** True while the app is on screen; the service only raises a notification when it isn't. */
    static volatile boolean foreground = false;

    private BroadcastReceiver receiver;

    @Override
    public void load() {
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                deliver(i);
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver,
            new IntentFilter(CrashGuardService.ACTION_CRASH), ContextCompat.RECEIVER_NOT_EXPORTED);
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
        Intent i = new Intent(getContext(), CrashGuardService.class);
        i.putExtra("tiltDeg", call.getFloat("tiltDeg", 85f));
        i.putExtra("recoveryDeg", call.getFloat("recoveryDeg", 55f));
        i.putExtra("holdMs", call.getLong("holdMs", 10_000L));
        i.putExtra("rider", call.getString("rider", "Rider"));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not start crash detection: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), CrashGuardService.class));
        call.resolve();
    }
}
