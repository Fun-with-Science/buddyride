package com.titans.accidiox;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Our own native plugin: background crash detection during a ride.
        registerPlugin(CrashGuardPlugin.class);
        // "Hey Ridey" wake word while the app is open.
        registerPlugin(WakeWordPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
