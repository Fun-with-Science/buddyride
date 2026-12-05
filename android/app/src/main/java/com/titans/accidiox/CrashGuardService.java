package com.titans.accidiox;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Watches the phone's motion sensor for the whole ride, even with the screen off or another
 * app in front. Same rule as Phone Mode and the hardware: the phone lying past tiltDeg for
 * holdMs is a crash; coming back under recoveryDeg resets the timer.
 *
 * On a crash it tells the app (which opens the "Are you okay?" screen) and, if the app is
 * not on screen, raises an alarm notification that opens it.
 */
public class CrashGuardService extends Service implements SensorEventListener {

    static final String ACTION_CRASH = "com.titans.accidiox.CRASH";
    static final String ACTION_STOP = "com.titans.accidiox.STOP_GUARD";
    static final String EXTRA_TILT = "crash_tilt";
    static final String EXTRA_HELD = "crash_held";
    private static final String CH_RIDE = "ride";
    private static final String CH_CRASH = "crash";
    private static final int ID_RIDE = 1;
    private static final int ID_CRASH = 2;

    static volatile boolean running = false;

    private SensorManager sensors;
    private PowerManager.WakeLock wakeLock;
    private float tiltDeg = 85f;
    private float recoveryDeg = 55f;
    private long holdMs = 10_000L;
    private String rider = "Rider";
    private long overSince = -1L;
    private boolean fired = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null) {
            tiltDeg = intent.getFloatExtra("tiltDeg", tiltDeg);
            recoveryDeg = intent.getFloatExtra("recoveryDeg", recoveryDeg);
            holdMs = intent.getLongExtra("holdMs", holdMs);
            String r = intent.getStringExtra("rider");
            if (r != null && !r.isEmpty()) rider = r;
        }
        // (Re)arm: a fresh start after "I'm okay" watches again from zero.
        fired = false;
        overSince = -1L;

        if (!running) {
            createChannels();
            int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
            ServiceCompat.startForeground(this, ID_RIDE, rideNotification(), type);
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
        }
        return START_STICKY;
    }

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

    private PendingIntent openApp(int tilt, int held, boolean crash) {
        Intent i = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (crash) i.putExtra(EXTRA_TILT, tilt).putExtra(EXTRA_HELD, held);
        return PendingIntent.getActivity(this, crash ? 2 : 1, i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification rideNotification() {
        Intent stop = new Intent(this, CrashGuardService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 3, stop, PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CH_RIDE)
            .setSmallIcon(R.drawable.ic_stat_ride)
            .setContentTitle("Ride in progress")
            .setContentText("Crash detection is on, " + rider + ". Ride safe.")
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
        running = false;
        super.onDestroy();
    }
}
