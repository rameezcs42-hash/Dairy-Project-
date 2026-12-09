# The app is a thin WebView shell (MainActivity, RideClient, QrFileChooser).
# Nothing is loaded reflectively, so R8 has almost nothing to keep.
#
# Keep the entry point and the classes Android instantiates from the manifest
# or the framework. Losing these produces a release build that crashes on
# launch with ClassNotFoundException - the classic R8 failure.
-keep class pk.raahi.sindh.MainActivity { *; }
-keep class pk.raahi.sindh.RideClient { *; }
-keep class pk.raahi.sindh.QrFileChooser { *; }

# WebView JS bridge / callback signatures
-keepclassmembers class * extends android.webkit.WebViewClient {
    public *;
}
-keepclassmembers class * extends android.webkit.WebChromeClient {
    public *;
}

# Keep line numbers so Play Console crash reports stay readable.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
