package com.titans.accidiox;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.core.content.ContextCompat;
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
 * "Hey Ridey": keeps Android's speech recognizer listening in a loop while the app is open,
 * and hands every phrase it hears to the screens, which look for the wake word. The start
 * and stop beeps the recognizer plays on each round are muted while it runs. Listening
 * pauses when the app goes to the background and resumes when it comes back.
 *
 * During a ride the crash guard service runs its own loop (which also works with the screen
 * off); this one then steps aside so the two never fight over the microphone, and takes over
 * again when the ride's loop ends.
 */
@CapacitorPlugin(
    name = "WakeWord",
    permissions = { @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class WakeWordPlugin extends Plugin implements RecognitionListener {

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable listenTask = this::listen;
    private final Runnable unmuteTask = () -> mute(false);
    private SpeechRecognizer recognizer;
    private BroadcastReceiver rideVoice;
    private boolean wanted = false; // the screens asked us to listen
    private boolean paused = false; // app is in the background
    private String language = "en-IN";

    @Override
    public void load() {
        rideVoice = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                if (CrashGuardService.voiceEnabled) yieldToRide();
                else if (wanted && !paused) {
                    // The ride's loop just let go of the mic: take over after it is released.
                    main.removeCallbacks(listenTask);
                    mute(true);
                    again(350);
                }
            }
        };
        ContextCompat.registerReceiver(getContext(), rideVoice,
            new IntentFilter(CrashGuardService.ACTION_VOICE_STATE), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    /** The ride voice loop is on: stop listening here (it hears the wake word for us). */
    private void yieldToRide() {
        main.removeCallbacks(listenTask);
        if (recognizer != null) recognizer.cancel();
        main.removeCallbacks(unmuteTask);
        main.postDelayed(unmuteTask, 350);
    }

    @PluginMethod
    public void start(PluginCall call) {
        language = call.getString("language", "en-IN");
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "afterMicPermission");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void afterMicPermission(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            call.reject("Microphone permission is needed for \"Hey Ridey\"");
            return;
        }
        begin(call);
    }

    private void begin(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("No speech service on this phone");
            return;
        }
        wanted = true;
        // During a ride the service's loop is listening already; this one starts when it ends.
        if (!CrashGuardService.voiceEnabled) {
            main.post(() -> {
                mute(true);
                listen();
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        main.post(() -> {
            main.removeCallbacks(listenTask);
            if (recognizer != null) recognizer.cancel();
            // Let the recognizer release the mic before anyone else opens it.
            main.removeCallbacks(unmuteTask);
            main.postDelayed(unmuteTask, 350);
            main.postDelayed(call::resolve, 250);
        });
    }

    private void listen() {
        if (!wanted || paused || CrashGuardService.voiceEnabled) return;
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(this);
        }
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        // Longer rounds = fewer restarts, so the start of "Hey Ridey" isn't cut off. The app reads
        // partial results, so it doesn't have to wait for the round to end.
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 6000L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        try {
            CrashGuardService.BeepMute.guardStart(getContext());
            recognizer.startListening(i);
        } catch (Exception e) {
            again(800);
        }
    }

    private void again(long delayMs) {
        if (!wanted || paused || CrashGuardService.voiceEnabled) return;
        main.removeCallbacks(listenTask);
        main.postDelayed(listenTask, delayMs);
    }

    /** Shared with the ride's loop, so neither un-mutes the beeps while the other listens. */
    private void mute(boolean on) {
        if (on) main.removeCallbacks(unmuteTask);
        CrashGuardService.BeepMute.hold(getContext(), this, on);
    }

    private void emit(Bundle b, boolean isFinal) {
        if (CrashGuardService.voiceEnabled) return; // the ride's loop reports what it hears
        ArrayList<String> m = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (m == null || m.isEmpty()) return;
        JSObject d = new JSObject();
        d.put("text", m.get(0));
        d.put("final", isFinal);
        notifyListeners("heard", d);
    }

    @Override public void onResults(Bundle results) { emit(results, true); again(60); }
    @Override public void onPartialResults(Bundle partial) { emit(partial, false); }

    @Override
    public void onError(int error) {
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            wanted = false;
            mute(false);
            return;
        }
        boolean busy = error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == SpeechRecognizer.ERROR_CLIENT;
        if (busy && recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
        again(busy ? 900 : error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_SERVER ? 3000 : 120);
    }

    @Override public void onReadyForSpeech(Bundle params) { CrashGuardService.BeepMute.guardEnd(getContext()); }
    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float rmsdB) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onEndOfSpeech() {}
    @Override public void onEvent(int eventType, Bundle params) {}

    @Override
    protected void handleOnPause() {
        paused = true;
        main.post(() -> {
            main.removeCallbacks(listenTask);
            if (recognizer != null) recognizer.cancel();
            mute(false);
        });
    }

    @Override
    protected void handleOnResume() {
        paused = false;
        if (wanted && !CrashGuardService.voiceEnabled) main.post(() -> { mute(true); listen(); });
    }

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        if (rideVoice != null) {
            try { getContext().unregisterReceiver(rideVoice); } catch (Exception ignored) {}
        }
        main.post(() -> {
            main.removeCallbacksAndMessages(null);
            if (recognizer != null) { recognizer.destroy(); recognizer = null; }
            mute(false);
        });
    }
}
