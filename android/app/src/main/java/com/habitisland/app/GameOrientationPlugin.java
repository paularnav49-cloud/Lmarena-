package com.habitisland.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "GameOrientation")
public class GameOrientationPlugin extends Plugin {
    @PluginMethod public void setLandscape(PluginCall call) { getActivity().runOnUiThread(() -> { getActivity().setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE); call.resolve(); }); }
    @PluginMethod public void setPortrait(PluginCall call) { getActivity().runOnUiThread(() -> { getActivity().getWindow().getDecorView().setSystemUiVisibility(0); getActivity().setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT); call.resolve(); }); }
    @PluginMethod public void setImmersive(PluginCall call) { boolean enabled=call.getBoolean("enabled", false); getActivity().runOnUiThread(() -> { int flags=enabled ? (android.view.View.SYSTEM_UI_FLAG_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE) : 0; getActivity().getWindow().getDecorView().setSystemUiVisibility(flags); call.resolve(); }); }
}
