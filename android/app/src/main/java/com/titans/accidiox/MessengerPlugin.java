package com.titans.accidiox;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.telephony.SmsManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * Lets the companion act from inside BuddyRide: send SMS straight from the phone (no app
 * switch, works without internet, ideal for crash alerts) and place calls directly.
 */
@CapacitorPlugin(
    name = "Messenger",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.SEND_SMS }),
        @Permission(alias = "phone", strings = { Manifest.permission.CALL_PHONE }),
    }
)
public class MessengerPlugin extends Plugin {

    @PluginMethod
    public void sendSms(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "afterSms");
            return;
        }
        doSend(call);
    }

    @PermissionCallback
    private void afterSms(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("SMS permission was not given");
            return;
        }
        doSend(call);
    }

    private void doSend(PluginCall call) {
        String text = call.getString("text", "");
        JSArray to = call.getArray("to", new JSArray());
        if (text == null || text.isEmpty() || to.length() == 0) {
            call.reject("Need a message and at least one number");
            return;
        }
        SmsManager sms = Build.VERSION.SDK_INT >= 31
            ? getContext().getSystemService(SmsManager.class)
            : SmsManager.getDefault();
        int sent = 0;
        JSArray failed = new JSArray();
        try {
            ArrayList<String> parts = sms.divideMessage(text);
            for (int i = 0; i < to.length(); i++) {
                String n = to.getString(i);
                if (n == null) continue;
                String number = n.replaceAll("[^0-9+]", "");
                if (number.length() < 6) { failed.put(n); continue; }
                try {
                    sms.sendMultipartTextMessage(number, null, parts, null, null);
                    sent++;
                } catch (Exception e) {
                    failed.put(n);
                }
            }
        } catch (Exception e) {
            call.reject("Could not send SMS: " + e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("sent", sent);
        r.put("failed", failed);
        call.resolve(r);
    }

    @PluginMethod
    public void call(PluginCall call) {
        if (getPermissionState("phone") != PermissionState.GRANTED) {
            requestPermissionForAlias("phone", call, "afterPhone");
            return;
        }
        doCall(call);
    }

    @PermissionCallback
    private void afterPhone(PluginCall call) {
        if (getPermissionState("phone") != PermissionState.GRANTED) {
            // Without the permission, hand over to the dialer with the number filled in.
            dial(call, Intent.ACTION_DIAL);
            return;
        }
        doCall(call);
    }

    private void doCall(PluginCall call) {
        dial(call, Intent.ACTION_CALL);
    }

    private void dial(PluginCall call, String action) {
        String n = call.getString("number", "");
        String number = n == null ? "" : n.replaceAll("[^0-9+]", "");
        if (number.length() < 3) {
            call.reject("No phone number");
            return;
        }
        try {
            Intent i = new Intent(action, Uri.parse("tel:" + number)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not place the call: " + e.getMessage());
        }
    }

    /** Asks for SMS and call permissions up front (from onboarding), so a crash alert never waits on a dialog. */
    @PluginMethod
    public void prepare(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED || getPermissionState("phone") != PermissionState.GRANTED) {
            requestPermissionForAliases(new String[] { "sms", "phone" }, call, "afterPrepare");
            return;
        }
        afterPrepare(call);
    }

    @PermissionCallback
    private void afterPrepare(PluginCall call) {
        JSObject r = new JSObject();
        r.put("sms", getPermissionState("sms") == PermissionState.GRANTED);
        r.put("phone", getPermissionState("phone") == PermissionState.GRANTED);
        call.resolve(r);
    }
}
