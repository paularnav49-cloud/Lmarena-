package com.habitisland.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(BackupSaverPlugin.class);
        registerPlugin(DebugBuildInfoPlugin.class);
        registerPlugin(GameOrientationPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
