# Tauri looks the plugin class up by name from JNI, so it must survive shrinking.
-keep class com.spoonsandforks.googleauth.GoogleAuthPlugin { *; }
-keep @app.tauri.annotation.TauriPlugin public class * {
    @app.tauri.annotation.Command public <methods>;
    public <init>(...);
}
-keep @app.tauri.annotation.InvokeArg public class * { *; }

# Credential Manager / Google ID relies on reflection over its own types.
-keep class com.google.android.libraries.identity.googleid.** { *; }
