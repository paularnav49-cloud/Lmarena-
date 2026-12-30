package com.habitisland.app;

import android.content.pm.ApplicationInfo;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DebugBuildInfo")
public class DebugBuildInfoPlugin extends Plugin {
    @PluginMethod
    public void getStatus(PluginCall call) {
        boolean isDebug = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        JSObject result = new JSObject();
        result.put("debug", isDebug);
        call.resolve(result);
    }
}
