package com.titans.accidiox;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;

/**
 * Watches the phone's motion sensor for the whole ride, even with the screen off or another
 * app in front. Same rule as Phone Mode and the hardware: the phone lying past tiltDeg for
 * holdMs is a crash; coming back under recoveryDeg resets the timer.
 *
 * On a crash it tells the app (which opens the "Are you okay?" screen) and, if the app is
 * not on screen, raises an alarm notification that opens it.
 *
 * With voice on (and the microphone allowed) it also keeps Android's speech recognizer
 * listening in a loop for the whole ride, so "Hey Ridey" works with the screen off or another
 * app in front. Every phrase it hears goes to the app as a "heard" event; the app looks for
 * the wake word. The app pauses the loop while it talks or uses the microphone itself.
 */
public class CrashGuardService extends Service implements SensorEventListener, RecognitionListener {

    static final String ACTION_CRASH = "com.titans.accidiox.CRASH";
    static final String ACTION_STOP = "com.titans.accidiox.STOP_GUARD";
    /** Service -> plugin: a phrase was heard (EXTRA_TEXT, EXTRA_FINAL). */
    static final String ACTION_HEARD = "com.titans.accidiox.HEARD";
    /** Service -> plugins: the ride voice loop was switched on/off, paused or resumed. */
    static final String ACTION_VOICE_STATE = "com.titans.accidiox.VOICE_STATE";
    /** Plugin -> service: release the microphone / listen again, without stopping the ride. */
    static final String ACTION_PAUSE_VOICE = "com.titans.accidiox.PAUSE_VOICE";
    static final String ACTION_RESUME_VOICE = "com.titans.accidiox.RESUME_VOICE";
    static final String EXTRA_TILT = "crash_tilt";
    static final String EXTRA_HELD = "crash_held";
    static final String EXTRA_TEXT = "heard_text";
    static final String EXTRA_FINAL = "heard_final";
    /** Echoed back in ACTION_VOICE_STATE so the plugin knows its pause was carried out. */
    static final String EXTRA_ACK = "voice_ack";
    private static final String CH_RIDE = "ride";
    private static final String CH_CRASH = "crash";
    private static final int ID_RIDE = 1;
    private static final int ID_CRASH = 2;

    static volatile boolean running = false;
    /** The ride voice loop owns the microphone for this ride (it may be paused for a moment). */
    static volatile boolean voiceEnabled = false;
    /** The app asked for a pause (its own speech or microphone use). */
    static volatile boolean voicePaused = false;

    /** True while the ride voice loop is running and not paused. */
    static boolean voiceActive() {
        return running && voiceEnabled && !voicePaused;
    }

    private SensorManager sensors;
    private PowerManager.WakeLock wakeLock;
    private float tiltDeg = 85f;
    private float recoveryDeg = 55f;
    private long holdMs = 10_000L;
    private String rider = "Rider";
    private long overSince = -1L;
    private boolean fired = false;

    // Ride voice loop. Everything below runs on the main thread.
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable listenTask = this::listen;
    private final Runnable unmuteTask = () -> BeepMute.hold(this, this, false);
    private SpeechRecognizer recognizer;
    private String language = "en-IN";
    private int failures = 0; // recognizer errors in a row, other than silence
    /** In the foreground with the microphone type (or below Android 11, where none is needed). */
    private boolean micForeground = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_PAUSE_VOICE.equals(action) || ACTION_RESUME_VOICE.equals(action)) {
            // Only touches the voice loop; never (re)arms or stops crash detection.
            int ack = intent.getIntExtra(EXTRA_ACK, 0);
            if (!running) {
                broadcastVoiceState(ack);
                stopSelf(startId);
                return START_NOT_STICKY;
            }
            if (ACTION_PAUSE_VOICE.equals(action)) pauseVoice();
            else resumeVoice();
            broadcastVoiceState(ack);
            return START_STICKY;
        }

        // A restart by the system after the process died (null intent) never turns the
        // microphone on: a background start can't use it and there is no app to listen to.
        boolean wantVoice = false;
        if (intent != null) {
            tiltDeg = intent.getFloatExtra("tiltDeg", tiltDeg);
            recoveryDeg = intent.getFloatExtra("recoveryDeg", recoveryDeg);
            holdMs = intent.getLongExtra("holdMs", holdMs);
            String r = intent.getStringExtra("rider");
            if (r != null && !r.isEmpty()) rider = r;
            String lang = intent.getStringExtra("language");
            if (lang != null && !lang.isEmpty()) language = lang;
            wantVoice = intent.getBooleanExtra("voice", true) && canUseVoice();
        }
        // (Re)arm: a fresh start after "I'm okay" watches again from zero.
        fired = false;
        overSince = -1L;

        if (!running) {
            createChannels();
            goForeground(wantVoice);
            sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
            Sensor acc = sensors != null ? sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) : null;
            if (acc != null) sensors.registerListener(this, acc, SensorManager.SENSOR_DELAY_UI);
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BuddyRide:crashGuard");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(6 * 60 * 60 * 1000L); // a ride, at most 6 hours
            }
            running = true;
        } else if (wantVoice && !micForeground) {
            // Started again (from the open app) with voice: add the microphone type now.
            goForeground(true);
        }

        if (wantVoice && micForeground) startVoice();
        else if (voiceEnabled) stopVoice();
        refreshRideNotification();
        return START_STICKY;
    }

    /**
     * Puts the service in the foreground. The microphone type is only asked for when the app
     * may record; Android 14+ throws if it can't (no permission, or started from the
     * background), and then the ride carries on with crash detection only.
     */
    private void goForeground(boolean withMic) {
        int base = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
        if (withMic) {
            int mic = Build.VERSION.SDK_INT >= 30 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0;
            try {
                ServiceCompat.startForeground(this, ID_RIDE, rideNotification(true), base | mic);
                micForeground = true;
                return;
            } catch (RuntimeException e) {
                // SecurityException / ForegroundServiceStartNotAllowedException: no voice this ride.
                micForeground = false;
            }
        }
        ServiceCompat.startForeground(this, ID_RIDE, rideNotification(false), base);
    }

    private boolean canUseVoice() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            && SpeechRecognizer.isRecognitionAvailable(this);
    }

    /* ---------------- crash detection ---------------- */

    @Override
    public void onSensorChanged(SensorEvent e) {
        if (fired) return;
        float x = e.values[0], y = e.values[1], z = e.values[2];
        double g = Math.sqrt(x * x + y * y + z * z);
        if (g < 1) return;
        double tilt = Math.toDegrees(Math.acos(Math.min(1.0, Math.abs(y) / g)));
        long now = SystemClock.elapsedRealtime();
        if (tilt >= tiltDeg) {
            if (overSince < 0) overSince = now;
            long held = now - overSince;
            if (held >= holdMs) {
                fired = true;
                onCrash((int) Math.round(tilt), (int) Math.round(held / 1000.0));
            }
        } else if (tilt < recoveryDeg) {
            overSince = -1L;
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    private void onCrash(int tilt, int heldSeconds) {
        Intent b = new Intent(ACTION_CRASH).setPackage(getPackageName());
        b.putExtra(EXTRA_TILT, tilt).putExtra(EXTRA_HELD, heldSeconds);
        sendBroadcast(b);
        if (!CrashGuardPlugin.foreground) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(ID_CRASH, crashNotification(tilt, heldSeconds));
            vibrate();
        }
    }

    /* ---------------- ride voice loop ("Hey Ridey" with the screen off) ---------------- */

    private void startVoice() {
        if (voiceEnabled) return; // already on for this ride (a re-arm keeps the loop going)
        voiceEnabled = true;
        failures = 0;
        broadcastVoiceState(0); // the in-app wake word loop steps aside and frees the mic
        if (!voicePaused) {
            main.removeCallbacks(unmuteTask);
            BeepMute.hold(this, this, true);
            again(400); // give the other loop a moment to release the microphone
        }
    }

    private void stopVoice() {
        voiceEnabled = false;
        voicePaused = false;
        releaseMic(true);
        broadcastVoiceState(0);
    }

    private void pauseVoice() {
        if (voicePaused) return;
        voicePaused = true;
        releaseMic(false);
    }

    private void resumeVoice() {
        if (!voicePaused) return;
        voicePaused = false;
        failures = 0;
        if (!voiceEnabled) return;
        main.removeCallbacks(unmuteTask);
        BeepMute.hold(this, this, true);
        again(60);
    }

    /** Stops listening right away; the beeps come back a little later, after the cancel tone. */
    private void releaseMic(boolean destroy) {
        main.removeCallbacks(listenTask);
        if (recognizer != null) {
            try {
                recognizer.cancel();
                if (destroy) recognizer.destroy();
            } catch (Exception ignored) {}
            if (destroy) recognizer = null;
        }
        main.removeCallbacks(unmuteTask);
        main.postDelayed(unmuteTask, 350);
    }

    private void listen() {
        if (!running || !voiceEnabled || voicePaused) return;
        try {
            if (recognizer == null) {
                recognizer = SpeechRecognizer.createSpeechRecognizer(this);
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
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            BeepMute.guardStart(this);
            recognizer.startListening(i);
        } catch (Exception e) {
            again(800);
        }
    }

    private void again(long delayMs) {
        if (!running || !voiceEnabled || voicePaused) return;
        main.removeCallbacks(listenTask);
        main.postDelayed(listenTask, delayMs);
    }

    private void emit(Bundle b, boolean isFinal) {
        if (!voiceEnabled || voicePaused) return;
        ArrayList<String> m = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (m == null || m.isEmpty() || m.get(0) == null) return;
        Intent h = new Intent(ACTION_HEARD).setPackage(getPackageName());
        h.putExtra(EXTRA_TEXT, m.get(0)).putExtra(EXTRA_FINAL, isFinal);
        sendBroadcast(h);
    }

    @Override public void onResults(Bundle results) { failures = 0; emit(results, true); again(60); }
    @Override public void onPartialResults(Bundle partial) { failures = 0; emit(partial, false); }

    @Override
    public void onError(int error) {
        if (!voiceEnabled || voicePaused) return; // after our own cancel()
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            // Microphone taken away (or not allowed in the background): crash detection carries on.
            stopVoice();
            refreshRideNotification();
            return;
        }
        boolean busy = error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == SpeechRecognizer.ERROR_CLIENT;
        if (busy && recognizer != null) {
            try { recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
        // 10 = too many requests, 11 = server disconnected (API 31+): back off like a network error.
        boolean slow = error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_SERVER
            || error == 10 || error == 11;
        long delay = busy ? 900 : slow ? 3000 : 120;
        // Silence (no match / timeout) is normal and means the recognizer works. Anything else
        // over and over (e.g. no audio) slows the loop down so a long ride doesn't spin.
        boolean quiet = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
        failures = quiet ? 0 : failures + 1;
        if (failures > 4) delay = Math.max(delay, Math.min(30_000L, 1000L * (failures - 4)));
        again(delay);
    }

    @Override public void onReadyForSpeech(Bundle params) { BeepMute.guardEnd(this); }
    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float rmsdB) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onEndOfSpeech() {}
    @Override public void onEvent(int eventType, Bundle params) {}

    private void broadcastVoiceState(int ack) {
        Intent s = new Intent(ACTION_VOICE_STATE).setPackage(getPackageName());
        s.putExtra("enabled", running && voiceEnabled).putExtra("paused", voicePaused).putExtra(EXTRA_ACK, ack);
        sendBroadcast(s);
    }

    /**
     * Mutes the system and notification streams (the recognizer's start/stop beeps) while any
     * listener wants them muted, and only un-mutes the streams it muted itself. Shared by this
     * service and WakeWordPlugin so neither un-mutes while the other is still listening.
     */
    static final class BeepMute {
        // Some phones play the "mic open" tone on the media stream. Mute it for the moment the
        // recognizer starts, but only when no music is playing, and give it back right after.
        private static boolean mediaMuted = false;
        private static final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());

        static synchronized void guardStart(Context c) {
            AudioManager a = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (a == null || mediaMuted || a.isMusicActive()) return;
            try {
                if (!a.isStreamMute(AudioManager.STREAM_MUSIC)) {
                    a.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0);
                    mediaMuted = true;
                    final Context app = c.getApplicationContext();
                    h.postDelayed(() -> guardEnd(app), 900);
                }
            } catch (SecurityException ignored) {}
        }

        static synchronized void guardEnd(Context c) {
            if (!mediaMuted) return;
            AudioManager a = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (a == null) return;
            try { a.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0); } catch (SecurityException ignored) {}
            mediaMuted = false;
        }

        private static final int[] STREAMS = { AudioManager.STREAM_SYSTEM, AudioManager.STREAM_NOTIFICATION };
        private static final Set<Object> owners = new HashSet<>();
        private static final Set<Integer> mutedByUs = new HashSet<>();

        static synchronized void hold(Context c, Object owner, boolean on) {
            boolean before = !owners.isEmpty();
            if (on) owners.add(owner); else owners.remove(owner);
            boolean after = !owners.isEmpty();
            if (before == after) return;
            AudioManager a = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (a == null) return;
            for (int s : STREAMS) {
                try {
                    if (after) {
                        if (!a.isStreamMute(s)) {
                            a.adjustStreamVolume(s, AudioManager.ADJUST_MUTE, 0);
                            mutedByUs.add(s);
                        }
                    } else if (mutedByUs.remove(s)) {
                        a.adjustStreamVolume(s, AudioManager.ADJUST_UNMUTE, 0);
                    }
                } catch (SecurityException ignored) {
                    // Do Not Disturb can forbid changing these; the beeps just stay audible.
                }
            }
        }
    }

    /* ---------------- notifications ---------------- */

    private PendingIntent openApp(int tilt, int held, boolean crash) {
        Intent i = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (crash) i.putExtra(EXTRA_TILT, tilt).putExtra(EXTRA_HELD, held);
        return PendingIntent.getActivity(this, crash ? 2 : 1, i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void refreshRideNotification() {
        if (!running) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        try { nm.notify(ID_RIDE, rideNotification(voiceEnabled)); } catch (RuntimeException ignored) {}
    }

    private Notification rideNotification(boolean voice) {
        Intent stop = new Intent(this, CrashGuardService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 3, stop, PendingIntent.FLAG_IMMUTABLE);
        String text = voice
            ? "Crash detection is on, " + rider + ". Say \"Hey Ridey\" any time."
            : "Crash detection is on, " + rider + ". Ride safe.";
        return new NotificationCompat.Builder(this, CH_RIDE)
            .setSmallIcon(R.drawable.ic_stat_ride)
            .setContentTitle("Ride in progress")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(openApp(0, 0, false))
            .addAction(0, "Stop watching", stopPi)
            .build();
    }

    private Notification crashNotification(int tilt, int held) {
        PendingIntent pi = openApp(tilt, held, true);
        return new NotificationCompat.Builder(this, CH_CRASH)
            .setSmallIcon(R.drawable.ic_stat_ride)
            .setContentTitle("Possible crash detected")
            .setContentText("Are you okay, " + rider + "? Tap now, or your family will be alerted.")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setFullScreenIntent(pi, true)
            .build();
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ride = new NotificationChannel(CH_RIDE, "Ride in progress", NotificationManager.IMPORTANCE_LOW);
        ride.setDescription("Shown while BuddyRide watches for crashes during a ride.");
        NotificationChannel crash = new NotificationChannel(CH_CRASH, "Crash alerts", NotificationManager.IMPORTANCE_HIGH);
        crash.setDescription("Loud alert when a possible crash is detected.");
        crash.enableVibration(true);
        crash.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        nm.createNotificationChannel(ride);
        nm.createNotificationChannel(crash);
    }

    private void vibrate() {
        Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null) return;
        long[] pattern = {0, 600, 300, 600, 300, 600};
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(pattern, -1));
    }

    @Override
    public void onDestroy() {
        if (sensors != null) sensors.unregisterListener(this);
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        boolean hadVoice = voiceEnabled;
        voiceEnabled = false;
        voicePaused = false;
        running = false;
        main.removeCallbacks(listenTask);
        if (recognizer != null) {
            try { recognizer.cancel(); recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
        // The main looper outlives the service, so the beeps still come back after the cancel tone.
        main.removeCallbacks(unmuteTask);
        main.postDelayed(unmuteTask, 350);
        if (hadVoice) broadcastVoiceState(0); // the in-app wake word loop may take over again
        super.onDestroy();
    }
}
